package com.kalenwallin.mymusic

import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.media.MediaExtractor
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Process
import android.provider.MediaStore
import com.kyant.taglib.Picture
import com.kyant.taglib.TagLib
import java.io.*
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.*
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONObject

// One transaction at a time. Never accept a filesystem path from either client.
object Replacement {
    private const val BUSY = "Another song edit is in progress. Answer its prompt on your phone first."
    private val busy = AtomicBoolean()
    private val requests = ConcurrentHashMap<String, CompletableFuture<Boolean>>()
    private var grantingActivity: Activity? = null
    @Synchronized fun answer(key: String, approved: Boolean, activity: Activity? = null) {
        if (approved && requests.containsKey(key)) grantingActivity = activity
        requests[key]?.complete(approved)
    }
    @Synchronized private fun releaseGrant() {
        grantingActivity?.let { activity -> activity.runOnUiThread { activity.finish() } }
        grantingActivity = null
    }
    fun active(key: String) = requests.containsKey(key)
    /** Stop waiting for an answer when the service closes, so the next edit is not blocked. */
    fun cancel() = requests.values.forEach { it.complete(false) }

    /** Wait for the user to approve Android's edit prompt, or its delete prompt, which also deletes the file. */
    private fun authorize(service: Music, uri: Uri, name: String, delete: Boolean = false) {
        // Deleting always asks, even for files MyMusic may already write.
        if (!delete && service.checkUriPermission(uri, Process.myPid(), Process.myUid(),
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED) return
        // MediaStore also allows the app that created a file to write without a grant.
        if (!delete && runCatching {
                service.contentResolver.openFileDescriptor(uri, "rw")?.use { true } == true
            }.getOrDefault(false)) return
        val key = UUID.randomUUID().toString()
        val result = CompletableFuture<Boolean>()
        requests[key] = result
        val manager = service.getSystemService(NotificationManager::class.java)
        try {
            val intent = Intent(service, FileAction::class.java).setData(uri)
                .putExtra("request", key).putExtra("op", if (delete) "delete" else "write").setAction(key).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val notification = Notification.Builder(service,"edits")
                .setSmallIcon(R.drawable.np_wave).setContentTitle(if (delete) "Allow MyMusic to delete this song?" else "Allow MyMusic to edit this song?")
                .setContentText(name).setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(service,0,intent,PendingIntent.FLAG_IMMUTABLE))
                .build()
            check(MainActivity.visible || manager.areNotificationsEnabled()) { "Open MyMusic on Android and try again." }
            manager.createNotificationChannel(NotificationChannel("edits", "Audio edits", NotificationManager.IMPORTANCE_HIGH))
            // Keep asking until the user answers: a swiped notification or an abandoned prompt comes back.
            var approved: Boolean? = null
            while (approved == null) {
                if (!FileAction.showing) {
                    if (MainActivity.visible) service.startActivity(intent)
                    else if (manager.activeNotifications.none { it.id == 35 }) manager.notify(35, notification)
                }
                approved = try { result.get(3, TimeUnit.SECONDS) } catch (_: TimeoutException) { null }
            }
            check(approved) {
                if (delete) "Song not deleted." else "Write permission declined. Original unchanged."
            }
        } finally {
            requests.remove(key)
            manager.cancel(35)
        }
    }

    private fun File.hash(): String = inputStream().use { stream ->
        val digest = MessageDigest.getInstance("SHA-256")
        val bytes = ByteArray(65536)
        while (true) {
            val n = stream.read(bytes)
            if (n < 0) break
            digest.update(bytes, 0, n)
        }
        digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun songUri(service: Music, id: String): Uri {
        val song = ContentUris.withAppendedId(service.library,id.toLong())
        val volume = service.contentResolver.query(song,arrayOf("volume_name"),null,null,null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        } ?: error("Song unavailable. Rescan your library.")
        return ContentUris.withAppendedId(MediaStore.Audio.Media.getContentUri(volume),id.toLong())
    }

    private fun checkAudio(file: File, message: String) {
        val extractor = MediaExtractor()
        try {
            extractor.setDataSource(file.path)
            check((0 until extractor.trackCount).any {
                extractor.getTrackFormat(it).getString("mime")?.startsWith("audio/") == true
            }) { message }
        } finally { extractor.release() }
    }

    /** Write a checked edit over the song, keeping a backup until the new bytes are verified. */
    private fun commit(service: Music, uri: Uri, source: File, edited: File, digest: String, expected: String, changed: String) {
        val backup = File.createTempFile("original-",".${source.extension}",service.filesDir)
        var keep = false
        try {
            val resolver = service.contentResolver
            requireNotNull(resolver.openInputStream(uri)).use { original ->
                backup.outputStream().use { original.copyTo(it); it.fd.sync() }
            }
            check(backup.hash() == expected && source.hash() == expected) { changed }
            fun write(file: File, hash: String) {
                requireNotNull(resolver.openOutputStream(uri,"wt")).use { out ->
                    file.inputStream().use { it.copyTo(out) }
                }
                check(source.hash() == hash)
            }
            try {
                write(edited,digest)
            } catch (e: Exception) {
                keep = true
                if (runCatching { write(backup,expected) }.isFailure)
                    error("Write failed. Recovery copy retained in MyMusic: ${backup.name}")
                keep = false
                error("Write failed. Original restored.")
            }
        } finally { if (!keep) backup.delete() }
    }

    /**
     * Copy every tag and embedded picture from the original into the edited file, then read the
     * edited file back and require an exact match, so a replacement never drops metadata.
     * [gain] holds the edit's measured ReplayGain 2.0 track gain and peak.
     */
    private val gainFormat = Regex("""(-?\d{1,2}\.\d{2} dB)\|(\d\.\d{6})""")
    private fun replayGain(header: String?) = header?.let(gainFormat::matchEntire)?.let { it.groupValues[1] to it.groupValues[2] }

    private fun preserveMetadata(source: File, edited: File, gain: Pair<String, String>?) {
        val failed = "Could not preserve the song's metadata. Original unchanged."
        val tags = TagLib.getMetadata(source.descriptor(), false)?.propertyMap
        val pictures = TagLib.getPictures(source.descriptor()) ?: emptyArray<Picture>()
        if (tags == null) {
            // TagLib can't read this format. Rely on FFmpeg's copy and check the cover Android sees.
            fun cover(file: File): ByteArray? {
                val reader = android.media.MediaMetadataRetriever()
                return try {
                    reader.setDataSource(file.path)
                    reader.embeddedPicture
                } finally { reader.release() }
            }
            val original = cover(source) ?: return
            check(original.contentEquals(cover(edited))) { failed }
            return
        }
        if (gain != null && tags.keys.any { it.startsWith("REPLAYGAIN_") }) {
            // The cut changed the loudness, so refresh the track values. Album values stay.
            tags["REPLAYGAIN_TRACK_GAIN"] = arrayOf(gain.first)
            tags["REPLAYGAIN_TRACK_PEAK"] = arrayOf(gain.second)
        }
        fun same(a: Map<String, Array<String>>, b: Map<String, Array<String>>) =
            a.keys == b.keys && a.all { (k, v) -> v.contentEquals(b[k]) }
        fun tagsMatch() = TagLib.getMetadata(edited.descriptor(), false)?.propertyMap?.let { same(tags, it) } == true
        fun picturesMatch(): Boolean {
            val saved = TagLib.getPictures(edited.descriptor()) ?: emptyArray<Picture>()
            return saved.size == pictures.size && pictures.indices.all {
                val (o, n) = pictures[it] to saved[it]
                o.data.contentEquals(n.data) && o.mimeType == n.mimeType &&
                    o.pictureType == n.pictureType && o.description == n.description
            }
        }
        val write = android.os.ParcelFileDescriptor.MODE_READ_WRITE
        if (!tagsMatch()) check(TagLib.savePropertyMap(edited.descriptor(write), tags) && tagsMatch()) { failed }
        if (!picturesMatch()) check(TagLib.savePictures(edited.descriptor(write), pictures) && picturesMatch()) { failed }
    }

    fun save(service: Music, id: String, headers: Map<String,String>, input: InputStream, local: Boolean) {
        check(busy.compareAndSet(false,true)) { BUSY }
        try {
            val source = service.files[id] ?: error("Song unavailable. Rescan your library.")
            val ext = headers["x-format"]
            check(ext in setOf("m4a","aac","wav","mp3","ogg","opus","flac") && source.extension.lowercase() == ext) {
                "Match the original format to replace."
            }
            val uri = songUri(service,id)
            val changed = "Song changed. Reopen it before replacing."
            val expected = (if (local) File(service.cacheDir,"original.audio").hash() else headers["x-original"]) ?: error(changed)
            check(source.hash() == expected) { changed }
            val edited = File.createTempFile("edit-", ".$ext",service.cacheDir)
            try {
                if (local) File(service.cacheDir,"original.audio.edited.$ext").copyTo(edited,true)
                else {
                    var remaining = headers.getValue("content-length").toLong()
                    check(remaining in 1..512000000L) { "Invalid export size." }
                    edited.outputStream().use { out ->
                        val bytes = ByteArray(65536)
                        while (remaining > 0) {
                            val n = input.read(bytes,0,minOf(remaining,bytes.size.toLong()).toInt())
                            check(n > 0) { "Incomplete upload." }
                            out.write(bytes,0,n)
                            remaining -= n
                        }
                    }
                }
                check(local || edited.hash() == headers["x-edited"]) { "Upload verification failed." }
                val gain=replayGain(headers["x-replaygain"])
                preserveMetadata(source,edited,gain)
                val digest = edited.hash()
                checkAudio(edited,"Invalid audio export.")
                authorize(service,uri,source.name)
                commit(service,uri,source,edited,digest,expected,changed)
                ReplayGain.replaced(service,id,gain)
                MediaScannerConnection.scanFile(service,arrayOf(source.path),null) { _, _ ->
                    service.scan(forceRefresh=true)
                }
            } finally { edited.delete() }
        } finally { releaseGrant(); busy.set(false) }
    }

    /**
     * Write the saved tag edit for one song into its file. The edit stays in MyMusic until the
     * rescanned file shows it, and stays there for good if Android or the format refuses.
     */
    fun writeTags(service: Music, id: String): Boolean {
        check(busy.compareAndSet(false,true)) { BUSY }
        try {
            val source = service.files[id] ?: error("Song unavailable. Rescan your library.")
            val snapshot = FutureTask { service.db.optJSONObject("tags")?.optJSONObject(id)?.toString() }
                .also { service.main.post(it) }.get() ?: return false
            val edit = JSONObject(snapshot)
            val row = service.info[id]
            // Only fields that differ from what Android read, so full dates and "3/12" track numbers survive.
            val changes = tagKeys.filter { (field,_) ->
                edit.has(field) && edit.optString(field) != "<unknown>" && edit.optString(field) != row?.optString(field).orEmpty()
            }.map { (field,key) -> key to edit.optString(field).trim() }
            val mark = edit.optString("artwork")
            val art = if (mark.isEmpty() || mark == "none") null
                else runCatching { service.artworkFile(id).readBytes() }.getOrNull()?.takeIf { imageType(it) != null }
                    ?: error("Edited album art is missing.")
            if (changes.isEmpty() && mark.isEmpty()) { forget(service,id,snapshot); return false }
            val uri = songUri(service,id)
            val changed = "Song changed while saving. Try again."
            val edited = File.createTempFile("tags-",".${source.extension}",service.cacheDir)
            try {
                source.copyTo(edited,true)
                val expected = edited.hash()
                val unsupported = "This file type can't store these tags."
                val tags = TagLib.getMetadata(edited.descriptor(),false)?.propertyMap ?: error(unsupported)
                for ((key,value) in changes) if (value.isEmpty()) tags.remove(key) else tags[key] = arrayOf(value)
                check(TagLib.savePropertyMap(edited.descriptor(android.os.ParcelFileDescriptor.MODE_READ_WRITE),tags)) { unsupported }
                if (mark.isNotEmpty()) {
                    val pictures = if (art == null) emptyArray() else arrayOf(Picture(art,"","Front Cover",imageType(art)!!))
                    check(TagLib.savePictures(edited.descriptor(android.os.ParcelFileDescriptor.MODE_READ_WRITE),pictures)) {
                        "This file type can't store album art."
                    }
                }
                check(TagLib.getAudioProperties(edited.descriptor()) != null) { unsupported }
                checkAudio(edited,unsupported)
                authorize(service,uri,source.name)
                // Stop the phone's player only for the write itself, never while Android is asking.
                val paused = FutureTask {
                    val playing = service.id == id && service.playing && !service.mac
                    if (playing) { service.capture(); service.release() }
                    playing
                }.also { service.main.post(it) }.get()
                try {
                    commit(service,uri,source,edited,edited.hash(),expected,changed)
                } finally { if (paused) service.main.post { service.load() } }
                MediaScannerConnection.scanFile(service,arrayOf(source.path),null) { _, _ ->
                    service.scan(forceRefresh=true)
                    forget(service,id,snapshot)
                }
                return true
            } finally { edited.delete() }
        } finally { releaseGrant(); busy.set(false) }
    }

    /** Permanently delete a song file once the user approves Android's prompt, then forget the song. */
    fun delete(service: Music, id: String) {
        check(busy.compareAndSet(false,true)) { BUSY }
        try {
            val source = service.files[id] ?: error("Song unavailable. Rescan your library.")
            authorize(service,songUri(service,id),source.name,delete=true)
            check(!source.exists()) { "Android could not delete this song." }
            FutureTask { service.forgetSong(id) }.also { service.main.post(it) }.get()
            service.scan()
        } finally { releaseGrant(); busy.set(false) }
    }

    /** Drop a tag edit the file now holds, unless the user saved a newer one meanwhile. */
    private fun forget(service: Music, id: String, snapshot: String) = service.main.post {
        val tags = service.db.getJSONObject("tags")
        if (tags.optJSONObject(id)?.toString() == snapshot) {
            tags.remove(id)
            service.artworkFile(id).delete()
            service.indexCovers()
            service.version++
            service.save()
            service.card.update()
        }
    }
}
