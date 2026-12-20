package com.kalenwallin.mymusic

import android.media.*
import android.os.Build
import org.json.JSONObject

// Owned by the music service's main thread. Keep only a short buffer so
// a disconnected browser can't leave a whole track playing on the phone.
class CutterPreview(private val music: Music) {
    private var output: AudioTrack? = null
    private var owner = ""
    private val expired = Runnable { stop() }
    private val focus = AudioManager.OnAudioFocusChangeListener { if (it < 0) stop() }

    fun stop() {
        val track = output ?: return
        output = null
        music.main.removeCallbacks(expired)
        track.pause()
        track.flush()
        track.release()
        music.audio.abandonAudioFocus(focus)
    }

    fun request(cmd: JSONObject, pcm: ByteArray?): String {
        val session = cmd.getString("session")
        val op = cmd.getString("op")
        if (op == "begin") {
            stop()
            if (music.playing) music.toggle(false)
            if (music.mac) return """{"mac":true}"""
            val rate = cmd.getInt("rate")
            require(rate in 8000..192000)
            val track = AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build())
                .setBufferSizeInBytes(rate * 4)
                .build()
            output = track
            owner = session
            try {
                check(music.audio.requestAudioFocus(focus, AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED)
                if (Build.VERSION.SDK_INT >= 31) track.setStartThresholdInFrames(1)
                track.play()
            } catch (e: Exception) {
                stop()
                throw e
            }
        }
        if (owner != session || output == null) return """{"stopped":true}"""
        if (op == "stop") {
            stop()
            return """{"stopped":true}"""
        }
        val track = requireNotNull(output)
        music.main.removeCallbacks(expired)
        music.main.postDelayed(expired, 4000)
        val written = if (pcm == null) 0 else {
            require(pcm.size % 4 == 0 && pcm.size <= track.sampleRate * 2)
            track.write(pcm, 0, pcm.size, AudioTrack.WRITE_NON_BLOCKING).also { check(it >= 0) }
        }
        return JSONObject().put("mac",false).put("frames",track.playbackHeadPosition)
            .put("accepted",written / 4).toString()
    }
}
