package com.kalenwallin.mymusic

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test

class TagExtensionTest {
    private fun extension(suffix: String, content: ByteArray): String {
        val file = File.createTempFile("tag", suffix)
        return try { file.writeBytes(content); tagExtension(file) } finally { file.delete() }
    }

    @Test fun mislabeledMp4UsesItsRealFormat() {
        val mp4 = byteArrayOf(0, 0, 0, 28) + "ftypisom".toByteArray()
        assertEquals("m4a", extension(".mp3", mp4))
        assertEquals("m4a", extension(".m4a", mp4))
        assertEquals("MP4", extension(".MP4", mp4))
    }

    @Test fun otherFilesKeepTheirExtension() {
        assertEquals("mp3", extension(".mp3", "ID3\u0004 and the rest".toByteArray()))
        assertEquals("flac", extension(".flac", "fLaC and the rest".toByteArray()))
        assertEquals("mp3", extension(".mp3", byteArrayOf(1, 2)))
    }
}
