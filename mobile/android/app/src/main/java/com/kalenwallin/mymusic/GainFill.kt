package com.kalenwallin.mymusic

import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import android.util.Log
import com.kalenwallin.mymusic.ReplayGain.onMain
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Settings → Library → Calculate missing ReplayGain. While it is on, measures the track gain of
 * every library song that has none, neither stored in MyMusic nor tagged in its file, one song at
 * a time in the background. Finished songs are stored as it goes, so a restart picks up where it
 * stopped. New songs are measured after the scan that finds them.
 */
class GainFill(private val service: Music) {
    /** A file as it was when it was last looked at. An edited file is looked at again. */
    private data class Stamp(val modified: Long, val size: Long)
    /** [failure] says why a song could not be measured. It is null for a song with a tag. */
    private class Skip(val stamp: Stamp, val failure: String?)
    private class Result(val file: File, val stamp: Stamp, val gain: Double, val peak: Double)
    private fun stamp(file: File) = Stamp(file.lastModified(), file.length())

    private val worker = Executors.newSingleThreadExecutor()
    private val wake by lazy {
        service.getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MyMusic:ReplayGain").apply { setReferenceCounted(false) }
    }
    // Songs with a ReplayGain tag, and songs that could not be measured.
    private val skip = ConcurrentHashMap<String, Skip>()
    @Volatile private var on = false
    // Settings → Library → Minimum length, in seconds.
    @Volatile private var minimum = 0.0
    @Volatile private var phase = "done"
    @Volatile private var left = 0

    // The rest is only used on the main thread.
    private val pending = HashMap<String, Result>()
    private var flushed = 0L
    private var running = false
    private var again = false
    private var revision = 0

    /** Follow the setting and look for songs to measure. Call on the main thread. */
    fun update() {
        on = service.settings.optBoolean("fillGains")
        minimum = service.settings.optDouble("minimum", 0.0)
        if (!on || worker.isShutdown) return
        if (running) { again = true; return }
        running = true
        phase = "checking"
        worker.execute {
            Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND)
            try { fill() } catch (e: Exception) {
                if (!worker.isShutdown) Log.w("MyMusic", "Library ReplayGain stopped", e)
            } finally {
                if (wake.isHeld) wake.release()
                service.main.post(::finished)
            }
        }
    }

    private fun finished() {
        flush()
        running = false
        phase = "done"
        if (again) { again = false; update() }
    }

    fun close() {
        flush()
        on = false
        worker.shutdownNow()
    }

    /** Clients read the database again when the revision changes. */
    fun status(): JSONObject = JSONObject().put("revision", revision).put("phase", phase).put("left", left)
        .put("failed", if (on) failed().size else 0)

    /** The songs that could not be measured, each with the reason. Call on the main thread. */
    fun failures() = JSONArray().apply {
        for ((id, skipped) in failed()) put(JSONObject().put("id", id).put("reason", skipped.failure))
    }

    // Read/Calculate RG may have found a gain since.
    private fun failed() = skip.filter { (id, skipped) -> skipped.failure != null && id in service.files && longEnough(id) && !known(id) }

    // The clients hide shorter songs from the library by the same rule.
    private fun longEnough(id: String) = service.duration(id) >= minimum * 1000

    private fun known(id: String) = id in pending || service.db.optJSONObject("gains")?.optJSONObject(id)?.has("track") == true

    private fun fill() {
        while (on) {
            wake.acquire(WAKE)
            phase = "checking"
            val files = service.files
            val unknown = service.onMain { files.filterKeys { longEnough(it) && !known(it) } }
            val missing = unknown.filter { (id, file) ->
                if (!on) return
                val stamp = stamp(file)
                if (skip[id]?.stamp == stamp) return@filter false
                val tagged = ReplayGain.tagged(file)
                if (tagged) skip[id] = Skip(stamp, null)
                !tagged
            }
            if (missing.isEmpty()) return
            left = missing.size
            phase = "measuring"
            for ((id, file) in missing) {
                // Read/Calculate RG from a song or album goes first.
                while (on && ReplayGain.calculating) Thread.sleep(500)
                if (!on) return
                // Skip songs that were moved, deleted, excluded, measured or made too short by the
                // settings in the meantime.
                if (service.files[id] == file && longEnough(id) && !service.onMain { known(id) }) {
                    wake.acquire(WAKE)
                    measure(id, file)
                }
                left--
            }
            service.onMain(::flush)
        }
    }

    private fun measure(id: String, file: File) {
        val stamp = stamp(file)
        val measured = runCatching { Loudness.measure(service.cacheDir, file) }
        if (worker.isShutdown) return
        val gain = measured.getOrNull()?.let { Loudness.gain(listOf(it.blocks)) }
        if (gain == null) {
            Log.w("MyMusic", "No ReplayGain for ${file.name}", measured.exceptionOrNull())
            skip[id] = Skip(stamp, failure(file, measured))
            return
        }
        val result = Result(file, stamp, gain, measured.getOrThrow().peak)
        service.onMain {
            if (pending.isEmpty()) flushed = SystemClock.elapsedRealtime()
            pending[id] = result
            // Each save writes the whole database, so store songs in groups.
            if (pending.size >= 25 || SystemClock.elapsedRealtime() - flushed > 30_000) flush()
        }
    }

    private fun flush() {
        if (pending.isEmpty() || worker.isShutdown) return
        val results = pending.toMap()
        pending.clear()
        // A song edited since it was measured is found again on the next pass.
        val changes = results.filter { (id, r) -> !known(id) && stamp(r.file) == r.stamp }
            .flatMap { (id, r) -> ReplayGain.values(id, "track", r.gain, r.peak) }
        if (changes.isEmpty()) return
        ReplayGain.put(service.db, changes)
        // The version stays, so edits made on a client meanwhile are not refused as conflicts. The
        // playing song also keeps its volume until it is next loaded.
        revision++
        service.save()
    }

    internal companion object {
        private const val WAKE = 15 * 60_000L

        /** Why a file has no gain, in words for the settings dialog. */
        fun failure(file: File, measured: kotlin.Result<Loudness.Measure>): String {
            measured.getOrNull()?.let {
                return when {
                    it.blocks.isEmpty() -> "Too short to measure. It has less than 0.4 seconds of audio."
                    it.peak == 0.0 -> "The song is completely silent."
                    else -> "Too quiet to measure."
                }
            }
            if (!file.exists()) return "The file no longer exists."
            if (file.length() == 0L) return "The file is empty."
            val error = measured.exceptionOrNull()
            val log = error?.message.orEmpty()
            fun has(text: String) = log.contains(text, ignoreCase = true)
            return when {
                generateSequence(error) { it.cause }.any { it.message == "Unsupported audio" } ->
                    "The audio has an unsupported sample rate or number of channels."
                has("Permission denied") -> "Android did not allow MyMusic to read the file."
                has("matches no streams") -> "The file has no audio track."
                has("Decoder not found") || has("no decoder") || has("unknown codec") || has("Decoding requested, but") ->
                    "The audio format is not supported."
                has("Invalid data found") || has("moov atom not found") || has("End of file") ->
                    "The file is damaged or is not a supported audio file."
                else -> {
                    // FFmpeg's last line sums up what stopped it. The path adds nothing here.
                    val line = log.lines().lastOrNull { it.isNotBlank() }?.replace(file.path, file.name)?.trim()
                    if (line == null) "The audio could not be decoded." else "The audio could not be decoded: ${line.take(200)}"
                }
            }
        }
    }
}
