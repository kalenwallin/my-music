package com.kalenwallin.mymusic

import android.content.Intent
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

class MusicTile : TileService() {
    // The tile and player share the main thread. Opening the shade never starts playback.
    companion object {
        const val ACTION = "com.kalenwallin.mymusic.TOGGLE_PLAYBACK"
        private var playing = false
        private var listener: MusicTile? = null

        fun update(active: Boolean) {
            if (playing == active) return
            playing = active
            listener?.render()
        }
    }

    override fun onStartListening() {
        listener = this
        render()
    }

    override fun onStopListening() {
        if (listener === this) listener = null
    }

    override fun onClick() {
        startForegroundService(Intent(this, Music::class.java).setAction(ACTION))
    }

    private fun render() {
        qsTile?.apply {
            state = if (playing) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
            updateTile()
        }
    }
}
