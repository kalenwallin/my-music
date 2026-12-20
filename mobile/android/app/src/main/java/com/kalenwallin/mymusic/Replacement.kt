package com.kalenwallin.mymusic

import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.media.MediaExtractor
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Process
import android.provider.MediaStore
import java.io.*
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.*
import java.util.concurrent.atomic.AtomicBoolean

// One transaction at a time. Never accept a filesystem path from either client.
object Replacement {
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

    private fun authorize(service: Music, uri: Uri, name: String) {
        if (service.checkUriPermission(uri, Process.myPid(), Process.myUid(),
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED) return
        // MediaStore also allows the app that created a file to write without a grant.
        if (runCatching {
                service.contentResolver.openFileDescriptor(uri, "rw")?.use { true } == true
            }.getOrDefault(false)) return
        val key = UUID.randomUUID().toString()
        val result = CompletableFuture<Boolean>()
        requests[key] = result
        val manager = service.getSystemService(NotificationManager::class.java)
        try {
            val intent = Intent(service, FileAction::class.java).setData(uri)
                .putExtra("request", key).setAction(key).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (MainActivity.visible) service.startActivity(intent)
            else {
                check(manager.areNotificationsEnabled()) { "Open MyMusic on Android and try again." }
                manager.createNotificationChannel(NotificationChannel("edits", "Audio edits", NotificationManager.IMPORTANCE_HIGH))
                manager.notify(35, Notification.Builder(service,"edits")
                    .setSmallIcon(R.drawable.np_wave).setContentTitle("Allow MyMusic to edit this song?")
                    .setContentText(name).setAutoCancel(true)
                    .setContentIntent(PendingIntent.getActivity(service,0,intent,PendingIntent.FLAG_IMMUTABLE))
                    .build())
            }
            check(result.get(90, TimeUnit.SECONDS)) { "Write permission declined. Original unchanged." }
        } catch (_: TimeoutException) {
            error("Permission timed out. Open MyMusic on Android and try again.")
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

    fun save(service: Music, id: String, headers: Map<String,String>, input: InputStream, local: Boolean) {
        check(busy.compareAndSet(false,true)) { "Another replacement is in progress." }
        try {
            val source = service.files[id] ?: error("Song unavailable. Rescan your library.")
            val ext = headers["x-format"]
            check(ext in setOf("m4a","aac","wav","mp3","ogg","opus","flac") && source.extension.lowercase() == ext) {
                "Match the original format to replace."
            }
            val song = ContentUris.withAppendedId(service.library,id.toLong())
            val volume = service.contentResolver.query(song,arrayOf("volume_name"),null,null,null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
            } ?: error("Song unavailable. Rescan your library.")
            val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.getContentUri(volume),id.toLong())
            val expected = if (local) File(service.cacheDir,"original.audio").hash() else headers["x-original"]
            val changed = "Song changed. Reopen it before replacing."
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
                val digest = edited.hash()
                check(local || digest == headers["x-edited"]) { "Upload verification failed." }
                val extractor = MediaExtractor()
                try {
                    extractor.setDataSource(edited.path)
                    check((0 until extractor.trackCount).any {
                        extractor.getTrackFormat(it).getString("mime")?.startsWith("audio/") == true
                    }) { "Invalid audio export." }
                } finally { extractor.release() }
                authorize(service,uri,source.name)
                val backup = File.createTempFile("original-",".$ext",service.filesDir)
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
                        if (runCatching { write(backup,requireNotNull(expected)) }.isFailure)
                            error("Write failed. Recovery copy retained in MyMusic: ${backup.name}")
                        keep = false
                        error("Write failed. Original restored.")
                    }
                } finally { if (!keep) backup.delete() }
                MediaScannerConnection.scanFile(service,arrayOf(source.path),null) { _, _ ->
                    service.scan()
                    service.libraryRevision++
                }
            } finally { edited.delete() }
        } finally { releaseGrant(); busy.set(false) }
    }
}
