package com.kalenwallin.mymusic

import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.*
import org.junit.Test

class ReplayGainTest {
    @Test fun readsGainTagsForAnalysisAndPlayback() {
        for (tag in listOf("-6 dB", " -6.00DB ", "-6"))
            assertEquals(-6.0, parseGain(tag))
        assertEquals(0.5, parseGain("+.5 dB"))
        for (tag in listOf("NaN", "bad", "1.2.3", "5 Hz"))
            assertNull(parseGain(tag))
        // Playback adds 4 dB to reach −14 LUFS, and never goes above full scale.
        assertEquals(0.5012f, volume(-10.0), 0.0001f)
        assertEquals(1f, volume(-4.0), 0f)
        assertEquals(1f, volume(-2.0), 0f)
        // A chosen level replaces −14 LUFS.
        assertEquals(0.5012f, volume(-6.0, -18.0), 0.0001f)
        assertEquals(0.5012f, volume(-13.0, -11.0), 0.0001f)
        assertEquals(1f, volume(6.0), 0f)
    }

    @Test fun boostStaysInRange() {
        assertEquals(0, boost(0.0))
        assertEquals(600, boost(6.0))
        assertEquals(1200, boost(40.0))
        assertEquals(0, boost(-3.0))
        assertEquals(0, boost(Double.NaN))
    }

    @Test fun stereoToneMatchesEbuMeter() {
        // A 1 kHz sine at -20 dBFS peak in each channel measures -20 LUFS.
        for (rate in listOf(44100, 48000)) {
            val meter = Loudness(rate, 2)
            val samples = FloatArray(rate * 2) { (0.1 * sin(2 * PI * 1000 * (it / 2) / rate)).toFloat() }
            samples.asList().chunked(2048).forEach { meter.add(it.toFloatArray(), it.size) }
            assertEquals(7, meter.blocks().size)
            assertEquals(0.1, meter.peak, 0.00001)
            assertEquals(2.0, Loudness.gain(listOf(meter.blocks()))!!, 0.06)
        }
    }

    @Test fun albumGatesQuietBlocksAndWeightsByDuration() {
        val loud = doubleArrayOf(0.1, 0.1, 0.1)
        val soft = doubleArrayOf(0.01, 0.0001, 0.0)
        // Only the first soft block passes both gates. Mean energy = 0.0775.
        assertEquals(-6.2, Loudness.gain(listOf(loud, soft))!!, 0.01)
        assertNull(Loudness.gain(listOf(doubleArrayOf(0.0, 1e-10))))
        val short = Loudness(48000, 1)
        short.add(FloatArray(19199) { 0.5f }, 19199)
        assertNull(Loudness.gain(listOf(short.blocks())))
    }

    @Test fun explainsWhyASongHasNoGain() {
        val file = java.io.File.createTempFile("song", ".mp3")
        try {
            fun measured(peak: Double, vararg blocks: Double) = GainFill.failure(file, Result.success(Loudness.Measure(blocks, peak)))
            fun failed(message: String, cause: Throwable? = null) =
                GainFill.failure(file, Result.failure(IllegalStateException(message, cause)))
            assertTrue(measured(0.5).startsWith("Too short"))
            assertEquals("The song is completely silent.", measured(0.0, 0.0))
            assertEquals("Too quiet to measure.", measured(0.00001, 1e-10))
            assertEquals("The file is empty.", failed("Invalid data found when processing input"))
            file.writeText("x")
            assertEquals("The file is damaged or is not a supported audio file.",
                failed("${file.path}: Invalid data found when processing input"))
            assertEquals("The file has no audio track.", failed("Stream map '0:a:0' matches no streams."))
            assertEquals("The audio has an unsupported sample rate or number of channels.",
                failed("Broken pipe", IllegalStateException("Unsupported audio")))
            assertEquals("The audio could not be decoded: ${file.name}: odd", failed("first\n${file.path}: odd\n"))
            assertEquals("The audio could not be decoded.", failed(""))
        } finally { file.delete() }
        assertEquals("The file no longer exists.", failedMissing(file))
    }

    private fun failedMissing(file: java.io.File) = GainFill.failure(file, Result.failure(IllegalStateException("No such file")))
}
