package com.kalenwallin.mymusic

import java.io.File
import java.io.RandomAccessFile

// TagLib saves ID3v2.4 tags, which hold the date in TDRC. Android only reads the year from the older
// TYER frame, so an MP3 that had one would lose its year in the library after any tag edit.

/** Dates without the repeats that TagLib reads from a tag holding both TDRC and TYER. */
internal fun dates(values: Array<String>): Array<String> = values.distinct()
    .let { all -> all.filter { date -> all.none { it != date && it.startsWith(date) } } }.toTypedArray()

/** Add a TYER frame beside the TDRC frame of an ID3v2.4 tag. Leaves every other file as it is. */
internal fun keepYear(file: File) {
    RandomAccessFile(file, "rw").use { io ->
        val head = ByteArray(10)
        if (io.length() < 10) return
        io.readFully(head)
        // TagLib writes no flags. An unsynchronised or extended tag needs more care than a year is worth.
        if (String(head, 0, 3, Charsets.ISO_8859_1) != "ID3" || head[3].toInt() != 4 || head[5].toInt() != 0) return
        val size = syncsafe(head, 6)
        if (10L + size > io.length()) return
        val tag = ByteArray(size)
        io.readFully(tag)
        var at = 0
        var year: String? = null
        while (at + 10 <= size && tag[at].toInt() != 0) {
            val length = syncsafe(tag, at + 4)
            if (at + 10L + length > size) return
            when (String(tag, at, 4, Charsets.ISO_8859_1)) {
                "TYER" -> return
                "TDRC" -> if (length > 1) {
                    val charset = when (tag[at + 10].toInt()) { 1 -> Charsets.UTF_16; 2 -> Charsets.UTF_16BE; else -> Charsets.UTF_8 }
                    year = Regex("^\\d{4}").find(String(tag, at + 11, length - 1, charset))?.value
                }
            }
            at += 10 + length
        }
        if (year == null || year == "0000") return
        val frame = "TYER".toByteArray() + syncsafe(5) + byteArrayOf(0, 0, 0) + year.toByteArray()
        if (at + frame.size <= size) {
            // The padding after the last frame has room.
            io.seek(10L + at)
            io.write(frame)
            return
        }
        val grown = File.createTempFile("year-", null, file.parentFile)
        try {
            grown.outputStream().use { out ->
                val padding = ByteArray(1024)
                out.write(head, 0, 6)
                out.write(syncsafe(at + frame.size + padding.size))
                out.write(tag, 0, at)
                out.write(frame)
                out.write(padding)
                file.inputStream().use { it.channel.position(10L + size); it.copyTo(out) }
            }
            grown.copyTo(file, true)
        } finally { grown.delete() }
    }
}

private fun syncsafe(bytes: ByteArray, at: Int) = (0..3).fold(0) { n, i -> (n shl 7) or (bytes[at + i].toInt() and 127) }
private fun syncsafe(n: Int) = ByteArray(4) { (n shr (21 - 7 * it) and 127).toByte() }
