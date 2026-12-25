package com.kalenwallin.mymusic

import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.media.MediaExtractor
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.PowerManager
import android.os.Process
import android.provider.MediaStore
import com.kalenwallin.mymusic.ReplayGain.onMain
import com.kyant.taglib.Picture
import com.kyant.taglib.TagLib
import java.io.*
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.*
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONObject

// One transaction at a time. Never accept a filesystem path from either client.
object Replacement {
    private const val BUSY = "Another song edit is in progress. Answer its prompt on your phone first."
    // Android refuses a request for more songs than this.
    private const val BATCH = 2000
    private val busy = AtomicBoolean()
    private val requests = ConcurrentHashMap<String, CompletableFuture<Boolean>>()
    // The songs each request asks about. Hundreds of them do not fit safely in an intent.
    private val songs = ConcurrentHashMap<String, List<Uri>>()
    fun uris(key: String) = songs[key].orEmpty()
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
    fun cancel() { stopped = true; requests.values.forEach { it.complete(false) } }

    private fun writable(service: Music, uri: Uri) =
        service.checkUriPermission(uri, Process.myPid(), Process.myUid(),
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED ||
            // MediaStore also allows the app that created a file to write without a grant.
            runCatching {
                service.contentResolver.openFileDescriptor(uri, "rw")?.use { true } == true
            }.getOrDefault(false)

    /** Wait for the user to approve Android's edit prompt, or its delete prompt, which also deletes the files. */
    private fun authorize(service: Music, uris: List<Uri>, name: String, delete: Boolean = false) {
        // Deleting always asks, even for files MyMusic may already write.
        if (!delete && uris.all { writable(service, it) }) return
        val key = UUID.randomUUID().toString()
        val result = CompletableFuture<Boolean>()
        songs[key] = uris
        requests[key] = result
        val manager = service.getSystemService(NotificationManager::class.java)
        try {
            val intent = Intent(service, FileAction::class.java)
                .putExtra("request", key).putExtra("op", if (delete) "delete" else "write").setAction(key).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val notification = Notification.Builder(service,"edits")
                .setSmallIcon(R.drawable.np_wave).setContentTitle(if (delete) "Allow MyMusic to delete this song?" 
                    else if (uris.size > 1) "Allow MyMusic to edit ${uris.size} songs?" else "Allow MyMusic to edit this song?")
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
            songs.remove(key)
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
        // Gapless playback must not have the file open while it changes.
        service.onMain { service.hold(uri.lastPathSegment.orEmpty()) }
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
        } finally {
            service.main.post { service.hold("") }
            if (!keep) backup.delete()
        }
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
        tags["DATE"]?.let { tags["DATE"] = dates(it) }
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
                keepYear(edited)
                val digest = edited.hash()
                checkAudio(edited,"Invalid audio export.")
                authorize(service,listOf(uri),source.name)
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
            val snapshot = service.onMain { service.db.optJSONObject("tags")?.optJSONObject(id)?.toString() } ?: return false
            val source = writeFile(service,id,snapshot) { uri, name -> authorize(service,listOf(uri),name) }
            if (source == null) { forget(service,mapOf(id to snapshot)); return false }
            MediaScannerConnection.scanFile(service,arrayOf(source.path),null) { _, _ ->
                service.scan(forceRefresh=true)
                if (holds(service,id,snapshot)) forget(service,mapOf(id to snapshot))
            }
            return true
        } finally { releaseGrant(); busy.set(false) }
    }

    // Only fields that differ from what Android read, so full dates and "3/12" track numbers survive.
    private fun changes(service: Music, id: String, edit: JSONObject): Map<String, String> {
        val row = service.info[id]
        return tagKeys.keys.filter { field ->
            edit.has(field) && edit.optString(field) != "<unknown>" && edit.optString(field) != row?.optString(field).orEmpty()
        }.associateWith { edit.optString(it).trim() }
    }

    /** Write one saved tag edit into its file and return the file, or null if it already holds the edit. */
    private fun writeFile(service: Music, id: String, snapshot: String, allow: (Uri, String) -> Unit): File? {
            val source = service.files[id] ?: error("Song unavailable. Rescan your library.")
            val edit = JSONObject(snapshot)
            val changes = changes(service,id,edit)
            val mark = edit.optString("artwork")
            val art = if (mark.isEmpty() || mark == "none") null
                else runCatching { service.artworkFile(id).readBytes() }.getOrNull()?.takeIf { imageType(it) != null }
                    ?: error("Edited album art is missing.")
            if (changes.isEmpty() && mark.isEmpty()) return null
            val uri = songUri(service,id)
            val changed = "Song changed while saving. Try again."
            val edited = File.createTempFile("tags-",".${tagExtension(source)}",service.cacheDir)
            try {
                source.copyTo(edited,true)
                val expected = edited.hash()
                val unsupported = "This file type can't store these tags."
                val tags = TagLib.getMetadata(edited.descriptor(),false)?.propertyMap ?: error(unsupported)
                tags["DATE"]?.let { tags["DATE"] = dates(it) }
                for ((field,value) in changes) if (field == "year" && value.isNotEmpty() && tags["DATE"]?.any { it.startsWith(value) } == true) {
                    // Android missed the year of a full date that is already in the file. keepYear adds it.
                } else if (value.isEmpty()) tags.remove(tagKeys.getValue(field)) else tags[tagKeys.getValue(field)] = arrayOf(value)
                check(TagLib.savePropertyMap(edited.descriptor(android.os.ParcelFileDescriptor.MODE_READ_WRITE),tags)) { unsupported }
                if (mark.isNotEmpty()) {
                    val pictures = if (art == null) emptyArray() else arrayOf(Picture(art,"","Front Cover",imageType(art)!!))
                    check(TagLib.savePictures(edited.descriptor(android.os.ParcelFileDescriptor.MODE_READ_WRITE),pictures)) {
                        "This file type can't store album art."
                    }
                }
                keepYear(edited)
                check(TagLib.getAudioProperties(edited.descriptor()) != null) { unsupported }
                checkAudio(edited,unsupported)
                allow(uri,source.name)
                // Stop the phone's player only for the write itself, never while Android is asking.
                val paused = FutureTask {
                    val playing = service.id == id && service.playing && !service.mac
                    if (playing) { service.capture(); service.release() }
                    playing
                }.also { service.main.post(it) }.get()
                try {
                    commit(service,uri,source,edited,edited.hash(),expected,changed)
                } finally { if (paused) service.main.post { service.load() } }
                return source
            } finally { edited.delete() }
    }

    // Progress of writeAll, which the clients show in Settings.
    @Volatile private var phase = "done"
    @Volatile private var left = 0
    @Volatile private var stopped = false
    @Volatile private var problem = ""
    private val failed = ConcurrentHashMap<String, String>()
    // An edit may have been written or discarded on its own since. Call on the main thread.
    private fun current(service: Music) = service.db.optJSONObject("tags").let { tags ->
        failed.filterKeys { tags?.has(it) == true && it in service.files }
    }
    fun status(service: Music): JSONObject = JSONObject().put("phase",phase).put("left",left)
        .put("failed",current(service).size).put("error",problem)
    fun failures(service: Music) = JSONArray().apply {
        for ((id, reason) in current(service)) put(JSONObject().put("id",id).put("reason",reason))
    }
    /** Finish the song being written, then stop. The other edits stay in MyMusic. */
    fun stopWriting() { if (phase != "done") cancel() }

    /** Write every saved tag edit into its song file in the background, after one approval for all of them. */
    fun writeAll(service: Music) {
        check(busy.compareAndSet(false,true)) { BUSY }
        stopped = false
        problem = ""
        failed.clear()
        left = 0
        phase = "asking"
        val wake = service.getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"MyMusic:Tags").apply { setReferenceCounted(false) }
        thread(name = "MyMusic tags") {
            try {
                val edits = service.onMain {
                    val tags = service.db.optJSONObject("tags") ?: JSONObject()
                    tags.keys().asSequence().filter { it in service.files }.associateWith { tags.getJSONObject(it).toString() }
                }
                val (waiting, written) = edits.entries.partition { (id, snapshot) ->
                    val edit = JSONObject(snapshot)
                    edit.optString("artwork").isNotEmpty() || changes(service,id,edit).isNotEmpty()
                }
                if (written.isNotEmpty()) forget(service,written.associate { it.key to it.value })
                left = waiting.size
                for (batch in waiting.chunked(BATCH)) {
                    if (stopped) break
                    phase = "asking"
                    val uris = HashMap<String, Uri>()
                    for ((id, _) in batch) runCatching { uris[id] = songUri(service,id) }
                        .onFailure { failed[id] = "Song unavailable. Rescan your library."; left-- }
                    if (uris.isEmpty()) continue
                    authorize(service,uris.values.toList(),"${uris.size} songs with edited tags")
                    phase = "writing"
                    // Reading the library again takes a while, so do it once for a group of songs.
                    for (group in batch.filter { it.key in uris }.chunked(50)) {
                        val done = HashMap<String, String>()
                        val paths = ArrayList<String>()
                        for ((id, snapshot) in group) {
                            if (stopped) break
                            wake.acquire(15 * 60_000L)
                            runCatching {
                                // Skip an edit that was changed or discarded meanwhile.
                                if (service.onMain { service.db.optJSONObject("tags")?.optJSONObject(id)?.toString() } != snapshot) return@runCatching
                                writeFile(service,id,snapshot) { uri, _ ->
                                    check(writable(service,uri)) { "Android did not allow MyMusic to edit this file." }
                                }?.let { paths.add(it.path) }
                                done[id] = snapshot
                            }.onFailure {
                                android.util.Log.w("MyMusic","Tag write failed",it)
                                failed[id] = if (it is IllegalStateException) it.message.orEmpty() else "Could not write the song file."
                            }
                            left--
                        }
                        settle(service,done,paths)
                        if (stopped) break
                    }
                    releaseGrant()
                }
            } catch (e: Exception) {
                android.util.Log.w("MyMusic","Tag writes stopped",e)
                if (!stopped) problem = if (e is IllegalStateException) e.message.orEmpty() else "Could not write the song files."
            } finally {
                if (wake.isHeld) wake.release()
                releaseGrant()
                phase = "done"
                busy.set(false)
            }
        }
    }

    /** Whether Android now reads an edit from its file. If not, the edit has to stay in MyMusic to be shown. */
    private fun holds(service: Music, id: String, snapshot: String): Boolean {
        val edit = JSONObject(snapshot)
        val row = service.info[id]
        fun wanted(field: String) = edit.optString(field).trim().takeUnless { it == "<unknown>" }.orEmpty()
        fun read(field: String) = row?.optString(field).orEmpty().trim()
        return listOf("title","artist","album","album_artist","composer","genre").all { wanted(it).isEmpty() || wanted(it) == read(it) } &&
            // Android may shorten a date to its year, but it must not lose it.
            (wanted("year").isEmpty() || read("year").isNotEmpty())
    }

    /** Rescan written files, then drop the edits that Android now reads from them. */
    private fun settle(service: Music, done: Map<String, String>, paths: List<String>) {
        if (done.isEmpty()) return
        if (paths.isNotEmpty()) {
            val scanned = CountDownLatch(paths.size)
            MediaScannerConnection.scanFile(service,paths.toTypedArray(),null) { _, _ -> scanned.countDown() }
            scanned.await(2,TimeUnit.MINUTES)
            service.scan(forceRefresh=true)
        }
        val (read, kept) = done.entries.partition { (id, snapshot) -> holds(service,id,snapshot) }
        for ((id, _) in kept) failed[id] = "The file was saved, but Android does not read all of its tags, so MyMusic keeps the edit."
        forget(service,read.associate { it.key to it.value })
    }

    /** Permanently delete a song file once the user approves Android's prompt, then forget the song. */
    fun delete(service: Music, id: String) {
        check(busy.compareAndSet(false,true)) { BUSY }
        try {
            val source = service.files[id] ?: error("Song unavailable. Rescan your library.")
            authorize(service,listOf(songUri(service,id)),source.name,delete=true)
            check(!source.exists()) { "Android could not delete this song." }
            FutureTask { service.forgetSong(id) }.also { service.main.post(it) }.get()
            service.scan()
        } finally { releaseGrant(); busy.set(false) }
    }

    /** Drop tag edits the files now hold, unless the user saved a newer one meanwhile. */
    private fun forget(service: Music, edits: Map<String, String>) = service.main.post {
        val tags = service.db.getJSONObject("tags")
        val held = edits.filter { (id, snapshot) -> tags.optJSONObject(id)?.toString() == snapshot }.keys
        if (held.isNotEmpty()) {
            for (id in held) {
                tags.remove(id)
                service.artworkFile(id).delete()
            }
            service.indexCovers()
            service.version++
            service.save()
            service.card.update()
        }
    }
}

/**
 * The extension TagLib needs for a file. TagLib goes by the name, so MPEG-4 audio named .mp3 would
 * get an ID3 tag in front of its header and become unreadable.
 */
internal fun tagExtension(file: File): String {
    val head = ByteArray(8)
    val mp4 = java.io.RandomAccessFile(file, "r").use {
        if (it.length() < head.size) return@use false
        it.readFully(head)
        String(head, 4, 4, Charsets.ISO_8859_1) == "ftyp"
    }
    return if (mp4 && file.extension.lowercase() !in setOf("m4a", "m4b", "m4p", "mp4", "3g2")) "m4a" else file.extension
}
