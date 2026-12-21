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
        assertEquals(0.5012f, volume(-6.0), 0.0001f)
        assertEquals(1f, volume(6.0), 0f)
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
}
