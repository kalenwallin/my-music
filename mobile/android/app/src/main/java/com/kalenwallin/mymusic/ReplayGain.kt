package com.kalenwallin.mymusic

import android.system.Os
import android.system.OsConstants
import com.arthenica.ffmpegkit.FFmpegKit
import com.arthenica.ffmpegkit.FFmpegSession
import com.arthenica.ffmpegkit.FFmpegSessionCompleteCallback
import com.arthenica.ffmpegkit.ReturnCode
import com.arthenica.ffmpegkit.Session
import com.kyant.taglib.TagLib
import org.json.JSONObject
import java.io.DataInputStream
import java.io.File
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.tan

/**
 * ITU-R BS.1770-4 loudness of decoded audio, measured like libebur128 and FFmpeg's ebur128:
 * K-weighting designed for the sample rate, 400 ms blocks every 100 ms, and the sample peak. The
 * block energies are kept, so an album gates all of its songs' blocks together.
 */
class Loudness(rate: Int, private val channels: Int) {
    private val segment = (rate + 5) / 10
    // 5.1 audio weights the surround channels and leaves out the LFE. Other layouts weigh 1.
    private val weights = DoubleArray(channels) { if (channels == 6) doubleArrayOf(1.0, 1.0, 1.0, 0.0, 1.41, 1.41)[it] else 1.0 }
    // A high shelf, then the RLB high-pass, as biquads with four values of state per channel each.
    private val s0: Double; private val s1: Double; private val s2: Double; private val sa1: Double; private val sa2: Double
    private val ha1: Double; private val ha2: Double
    private val state = Array(channels) { DoubleArray(8) }
    private var segments = DoubleArray(1024)
    private var count = 0
    private var frames = 0
    private var energy = 0.0
    var peak = 0.0
        private set

    init {
        var k = tan(PI * 1681.974450955533 / rate)
        var q = 0.7071752369554196
        val vh = 10.0.pow(3.999843853973347 / 20)
        val vb = vh.pow(0.4996667741545416)
        var a0 = 1 + k / q + k * k
        s0 = (vh + vb * k / q + k * k) / a0
        s1 = 2 * (k * k - vh) / a0
        s2 = (vh - vb * k / q + k * k) / a0
        sa1 = 2 * (k * k - 1) / a0
        sa2 = (1 - k / q + k * k) / a0
        k = tan(PI * 38.13547087602444 / rate)
        q = 0.5003270373238773
        a0 = 1 + k / q + k * k
        ha1 = 2 * (k * k - 1) / a0
        ha2 = (1 - k / q + k * k) / a0
    }

    /** Add [n] interleaved samples at full scale ±1. */
    fun add(x: FloatArray, n: Int) {
        var i = 0
        while (i + channels <= n) {
            var sum = 0.0
            for (c in 0 until channels) {
                val v = x[i + c].toDouble()
                if (abs(v) > peak) peak = abs(v)
                val s = state[c]
                val y = s0 * v + s1 * s[0] + s2 * s[1] - sa1 * s[2] - sa2 * s[3]
                s[1] = s[0]; s[0] = v; s[3] = s[2]; s[2] = y
                val z = y - 2 * s[4] + s[5] - ha1 * s[6] - ha2 * s[7]
                s[5] = s[4]; s[4] = y; s[7] = s[6]; s[6] = z
                sum += weights[c] * z * z
            }
            energy += sum
            if (++frames == segment) {
                if (count == segments.size) segments = segments.copyOf(count * 2)
                segments[count++] = energy
                energy = 0.0
                frames = 0
            }
            i += channels
        }
    }

    /** Mean-square energy of each complete 400 ms block, one every 100 ms. */
    fun blocks() = DoubleArray(maxOf(0, count - 3)) {
        (segments[it] + segments[it + 1] + segments[it + 2] + segments[it + 3]) / (4.0 * segment)
    }

    class Measure(val blocks: DoubleArray, val peak: Double)

    companion object {
        /**
         * ReplayGain 2.0 gain in dB against the −18 LUFS reference: integrated loudness after the
         * −70 LUFS absolute gate and the −10 LU relative gate, or null for silence.
         */
        fun gain(blocks: List<DoubleArray>): Double? {
            val absolute = 10.0.pow((-70 + 0.691) / 10)
            var sum = 0.0
            var n = 0
            for (b in blocks) for (e in b) if (e >= absolute) { sum += e; n++ }
            if (n == 0) return null
            val relative = maxOf(absolute, sum / n / 10)
            sum = 0.0
            n = 0
            for (b in blocks) for (e in b) if (e >= relative) { sum += e; n++ }
            if (n == 0) return null
            val lufs = -0.691 + 10 * log10(sum / n)
            if (lufs <= -70) return null
            return round((-18 - lufs).coerceIn(-51.0, 51.0) * 100) / 100
        }

        /**
         * Decode the file's first audio track with FFmpeg in this process, as the cutter's
         * measurement does, and measure it at its own sample rate and channel count. Android's
         * codecs run in another process and cost a round trip per frame, many times slower.
         */
        fun measure(cache: File, file: File): Measure {
            val fifo = File(cache, "gain-${System.nanoTime()}.wav")
            Os.mkfifo(fifo.path, 384)
            // The meter's end holds a writer of its own until FFmpeg finishes, so reading never
            // stops early and never waits forever when FFmpeg fails before opening the pipe. A
            // FIFO opens without waiting only once its other end is open, hence the probe.
            val probe = Os.open(fifo.path, OsConstants.O_RDONLY or OsConstants.O_NONBLOCK, 0)
            val writer = Os.open(fifo.path, OsConstants.O_WRONLY, 0)
            val reader = Os.open(fifo.path, OsConstants.O_RDONLY, 0)
            Os.close(probe)
            val writing = AtomicBoolean(true)
            fun release() { if (writing.getAndSet(false)) runCatching { Os.close(writer) } }
            var session: Session? = null
            val done = CountDownLatch(1)
            try {
                val run: Session = FFmpegKit.executeWithArgumentsAsync(arrayOf(
                    "-nostdin", "-hide_banner", "-nostats", "-v", "error", "-i", file.path, "-map", "0:a:0", "-vn",
                    "-map_metadata", "-1", "-c:a", "pcm_f32le", "-f", "wav", "-y", fifo.path,
                ), object : FFmpegSessionCompleteCallback {
                    override fun apply(session: FFmpegSession) { release(); done.countDown() }
                })
                session = run
                val measured = runCatching { DataInputStream(FileInputStream(reader)).use(::read) }
                // Android's FileInputStream does not own this descriptor. Close it explicitly
                // before waiting so a rejected WAV header cannot leave FFmpeg blocked writing.
                if (measured.isFailure) runCatching { Os.close(reader) }
                done.await()
                if (!ReturnCode.isSuccess(run.getReturnCode()))
                    throw IllegalStateException(run.getAllLogsAsString()?.trim().orEmpty().ifEmpty { "FFmpeg failed" }, measured.exceptionOrNull())
                return measured.getOrThrow()
            } finally {
                if (done.count > 0L) session?.let { FFmpegKit.cancel(it.getSessionId()) }
                release()
                runCatching { Os.close(reader) }
                fifo.delete()
            }
        }

        /** Meter a stream of 32-bit float WAV, as FFmpeg writes it to a pipe. */
        private fun read(input: DataInputStream): Measure {
            fun int(bytes: Int) = (0 until bytes).sumOf { (input.readUnsignedByte() shl (8 * it)).toLong() }.toInt()
            fun skip(bytes: Int) = repeat(bytes) { input.readByte() }
            check(input.readInt() == 0x52494646) { "Not WAV" } // RIFF
            int(4)
            check(input.readInt() == 0x57415645) { "Not WAV" } // WAVE
            var rate = 0
            var channels = 0
            while (true) {
                val id = input.readInt()
                val size = int(4)
                if (id == 0x64617461) break // data, to the end of the stream
                if (id == 0x666d7420) { // fmt
                    int(2)
                    channels = int(2)
                    rate = int(4)
                    int(6)
                    check(int(2) == 32) { "Not float" }
                    skip(size - 16)
                } else skip(size + (size and 1))
            }
            check(rate > 0 && channels in 1..8) { "Unsupported audio" }
            val meter = Loudness(rate, channels)
            val frame = 4 * channels
            val bytes = ByteArray(frame shl 13)
            val samples = FloatArray(bytes.size / 4)
            var carry = 0
            while (true) {
                val n = input.read(bytes, carry, bytes.size - carry)
                if (n < 0) break
                val total = carry + n
                val whole = total - total % frame
                ByteBuffer.wrap(bytes, 0, whole).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(samples, 0, whole / 4)
                meter.add(samples, whole / 4)
                System.arraycopy(bytes, whole, bytes, 0, total - whole)
                carry = total - whole
            }
            return Measure(meter.blocks(), meter.peak)
        }
    }
}

/**
 * Read/Calculate RG from Song info. MyMusic keeps calculated values
 * in its database under "gains" and never writes it into the song file. Stored values take
 * precedence over the file's ReplayGain tags in Song info and for playback, field by field.
 */
object ReplayGain {
    private val busy = AtomicBoolean()
    val calculating get() = busy.get()

    private class Embedded(val track: Double?, val album: Double?)
    private fun embedded(file: File): Embedded {
        val tags = runCatching { TagLib.getMetadata(file.descriptor(), false)?.propertyMap }.getOrNull()
        fun value(key: String) = tags?.get(key)?.firstNotNullOfOrNull(::parseGain)
        return Embedded(value("REPLAYGAIN_TRACK_GAIN"), value("REPLAYGAIN_ALBUM_GAIN"))
    }

    /** Whether the file carries a track gain, which playback uses when MyMusic has none stored. */
    fun tagged(file: File) = embedded(file).track != null

    internal fun <T> Music.onMain(block: () -> T): T = FutureTask(block).also { main.post(it) }.get()

    /** The stored fields of one measured gain. */
    fun values(song: String, field: String, gain: Double?, peak: Double?) = listOf(
        Triple(song, field, gain),
        Triple(song, field + "Peak", peak?.let { round(it * 1e6) / 1e6 }),
    )

    fun put(db: JSONObject, changes: List<Triple<String, String, Double?>>) {
        val gains = db.optJSONObject("gains") ?: JSONObject().also { db.put("gains", it) }
        for ((song, field, value) in changes) {
            val entry = gains.optJSONObject(song) ?: JSONObject().also { gains.put(song, it) }
            if (value == null) entry.remove(field) else entry.put(field, value)
            if (entry.length() == 0) gains.remove(song)
        }
    }

    private fun Music.store(changes: List<Triple<String, String, Double?>>) {
        put(db, changes)
        // The phone's player picks up a new track gain right away. A crossfade reads it on its next step.
        if (changes.any { it.first == id } && settings.optBoolean("normalize") && !mac) {
            gain = trackVolume(id)
            if (tail == null) runCatching { mp?.setVolume(gain, gain) }
        }
        version++
        save()
    }

    /**
     * Read or calculate ReplayGain for one song. [album] lists its album's songs when album gain
     * is wanted. A value already known, stored or tagged, stays unless [reload]. [preferTags]
     * uses the file's tags where it has them instead of analyzing the audio. The result holds the
     * song's track and album gain afterwards, or skipped when there was nothing to do.
     */
    fun calculate(service: Music, id: String, album: List<String>?, reload: Boolean, preferTags: Boolean, allTracks: Boolean = false): JSONObject {
        check(busy.compareAndSet(false, true)) { "ReplayGain is already being calculated." }
        try {
            val files = service.files
            val file = files[id] ?: error("Song unavailable. Rescan your library.")
            val saved = service.onMain { JSONObject(service.db.optJSONObject("gains")?.toString() ?: "{}") }
            fun stored(song: String, field: String) = saved.optJSONObject(song)?.takeIf { it.has(field) }?.optDouble(field)
            val tags = embedded(file)
            var track = reload || (stored(id, "track") ?: tags.track) == null
            var albumGain = album != null && (reload || (stored(id, "album") ?: tags.album) == null)
            if (!track && !albumGain) return JSONObject().put("skipped", true)
            val changes = ArrayList<Triple<String, String, Double?>>()
            fun set(song: String, field: String, gain: Double?, peak: Double?) {
                changes += values(song, field, gain, peak)
            }
            // Reading tags drops MyMusic's own value, so the file's tags apply again.
            if (preferTags && track && tags.track != null) { set(id, "track", null, null); track = false }
            if (preferTags && albumGain && tags.album != null) { set(id, "album", null, null); albumGain = false }
            if (track || albumGain) {
                val songs = if (albumGain) (album!! + id).distinct() else listOf(id)
                check(songs.all { it in files }) { "Album changed. Rescan your library." }
                val measured = songs.associateWith { song ->
                    val f = files.getValue(song)
                    runCatching { Loudness.measure(service.cacheDir, f) }.getOrElse {
                        android.util.Log.w("MyMusic", "ReplayGain analysis failed for ${f.name}", it)
                        error("Could not analyze ${f.name}.")
                    }
                }
                if (track) {
                    val m = measured.getValue(id)
                    set(id, "track", Loudness.gain(listOf(m.blocks)) ?: error("This song is too quiet or too short to measure."), m.peak)
                }
                if (albumGain) {
                    val gain = Loudness.gain(measured.values.map { it.blocks }) ?: error("This album is too quiet or too short to measure.")
                    val peak = measured.values.maxOf { it.peak }
                    for ((song, m) in measured) {
                        val existing = if (song == id) tags else embedded(files.getValue(song))
                        // All songs contribute to the measurement, even when Skip protects their values.
                        if (reload || (stored(song, "album") ?: existing.album) == null)
                            set(song, "album", gain, peak)
                        if (song != id && ((allTracks && reload) || (stored(song, "track") == null && existing.track == null)))
                            Loudness.gain(listOf(m.blocks))?.let { set(song, "track", it, m.peak) }
                    }
                }
            }
            return service.onMain {
                service.store(changes)
                val entry = service.db.optJSONObject("gains")?.optJSONObject(id)
                JSONObject().put("track", entry?.takeIf { it.has("track") }?.optDouble("track") ?: tags.track)
                    .put("album", entry?.takeIf { it.has("album") }?.optDouble("album") ?: tags.album)
                    .put("analyzed", changes.any { it.third != null })
            }
        } finally { busy.set(false) }
    }

    /**
     * The cutter replaced the song in place, so a track gain MyMusic calculated earlier no longer
     * fits. Take the edit's measurement, or drop the stored value when there is none.
     */
    fun replaced(service: Music, id: String, measured: Pair<String, String>?) = service.main.post {
        if (service.db.optJSONObject("gains")?.optJSONObject(id)?.has("track") != true) return@post
        val gain = measured?.first?.substringBefore(" ")?.toDoubleOrNull()
        val peak = measured?.second?.toDoubleOrNull()
        service.store(listOf(Triple(id, "track", gain), Triple(id, "trackPeak", gain?.let { peak })))
    }
}
