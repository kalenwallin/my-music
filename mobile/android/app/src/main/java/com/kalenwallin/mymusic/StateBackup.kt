package com.kalenwallin.mymusic

import android.app.backup.BackupAgent
import android.app.backup.BackupDataInput
import android.app.backup.BackupDataOutput
import android.os.ParcelFileDescriptor
import android.util.AtomicFile
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

/**
 * Sends the library state to the phone's Google backup.
 *
 * This is a key/value agent because Android's file backup can wait a week, skips apps with a
 * foreground service and stops the app afterwards. This kind runs beside playback. Android allows 5 MB, so the state is
 * compressed and edited artwork is left out, as it is in exported backups.
 */
class StateBackup : BackupAgent() {
    private val state get() = File(filesDir, "state.json")

    override fun onBackup(old: ParcelFileDescriptor?, data: BackupDataOutput, new: ParcelFileDescriptor) {
        // Read the file directly. AtomicFile.openRead can discard a write in progress.
        val bytes = if (state.exists()) state.readBytes() else return
        val hash = sha(bytes)
        val last = old?.let { FileInputStream(it.fileDescriptor).readBytes() }
        if (last == null || !last.contentEquals(hash)) {
            val packed = ByteArrayOutputStream().also { out ->
                GZIPOutputStream(out).use { it.write(bytes) }
            }.toByteArray()
            data.writeEntityHeader(KEY, packed.size)
            data.writeEntityData(packed, packed.size)
        }
        FileOutputStream(new.fileDescriptor).write(hash)
    }

    override fun onRestore(data: BackupDataInput, appVersionCode: Int, new: ParcelFileDescriptor) {
        while (data.readNextHeader()) {
            if (data.key != KEY) { data.skipEntityData(); continue }
            val packed = ByteArray(data.dataSize)
            var read = 0
            while (read < packed.size) {
                val n = data.readEntityData(packed, read, packed.size - read)
                check(n > 0) { "Backup ended early" }
                read += n
            }
            val bytes = GZIPInputStream(packed.inputStream()).use { it.readBytes() }
            val file = AtomicFile(state)
            val out = file.startWrite()
            try { out.write(bytes); file.finishWrite(out) } catch (e: Exception) { file.failWrite(out); throw e }
            FileOutputStream(new.fileDescriptor).write(sha(bytes))
        }
    }

    private fun sha(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes)
    private companion object { const val KEY = "state" }
}
