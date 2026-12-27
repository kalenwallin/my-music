package com.kalenwallin.mymusic

import android.os.ParcelFileDescriptor
import com.kyant.taglib.TagLib
import java.io.File

internal fun File.descriptor(mode:Int=ParcelFileDescriptor.MODE_READ_ONLY)=ParcelFileDescriptor.open(this,mode).detachFd()
internal val tagKeys=mapOf("title" to "TITLE","artist" to "ARTIST","album" to "ALBUM","album_artist" to "ALBUMARTIST","composer" to "COMPOSER","genre" to "GENRE","year" to "DATE","track" to "TRACKNUMBER")

private val gainTag = Regex("""([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:dB)?""", RegexOption.IGNORE_CASE)
internal fun parseGain(value: String) = gainTag.matchEntire(value.trim())?.groupValues?.get(1)
    ?.toDoubleOrNull()?.takeIf { it.isFinite() }

// Gains are measured against ReplayGain's −18 LUFS. Playback aims for the level chosen in Settings, by
// default −14 LUFS, about as loud as Spotify and YouTube Music.
const val GAIN_TARGET=-14.0
// This only attenuates: the player can't raise its volume above full scale, so it never clips.
fun volume(db:Double,target:Double=GAIN_TARGET)=Math.pow(10.0,(db+target+18)/20).toFloat().coerceIn(.01f,1f)
// The volume boost in millibels, from the setting in dB.
const val MAX_BOOST=12.0
fun boost(db:Double)=if(db.isFinite())(db.coerceIn(0.0,MAX_BOOST)*100).toInt() else 0
fun File.gain(target:Double):Float = runCatching{
    val db=TagLib.getMetadataPropertyValues(descriptor(),"REPLAYGAIN_TRACK_GAIN")?.firstNotNullOfOrNull(::parseGain)?:return 1f
    volume(db,target)
}.getOrDefault(1f)
