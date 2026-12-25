package com.kalenwallin.mymusic

import android.os.ParcelFileDescriptor
import com.kyant.taglib.TagLib
import java.io.File

internal fun File.descriptor(mode:Int=ParcelFileDescriptor.MODE_READ_ONLY)=ParcelFileDescriptor.open(this,mode).detachFd()
internal val tagKeys=mapOf("title" to "TITLE","artist" to "ARTIST","album" to "ALBUM","album_artist" to "ALBUMARTIST","composer" to "COMPOSER","genre" to "GENRE","year" to "DATE","track" to "TRACKNUMBER")

private val gainTag = Regex("""([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:dB)?""", RegexOption.IGNORE_CASE)
internal fun parseGain(value: String) = gainTag.matchEntire(value.trim())?.groupValues?.get(1)
    ?.toDoubleOrNull()?.takeIf { it.isFinite() }

// Gains are measured against ReplayGain's −18 LUFS. Playback aims for −14 LUFS instead, about as loud
// as Spotify and YouTube Music.
private const val PREAMP=4.0
// This only attenuates: the player can't raise its volume above full scale, so it never clips.
fun volume(db:Double)=Math.pow(10.0,(db+PREAMP)/20).toFloat().coerceIn(.01f,1f)
fun File.gain():Float = runCatching{
    val db=TagLib.getMetadataPropertyValues(descriptor(),"REPLAYGAIN_TRACK_GAIN")?.firstNotNullOfOrNull(::parseGain)?:return 1f
    volume(db)
}.getOrDefault(1f)
