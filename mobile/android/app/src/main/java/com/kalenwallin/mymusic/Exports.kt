package com.kalenwallin.mymusic

import android.os.ParcelFileDescriptor
import com.kyant.taglib.TagLib
import java.io.File

internal fun File.descriptor(mode:Int=ParcelFileDescriptor.MODE_READ_ONLY)=ParcelFileDescriptor.open(this,mode).detachFd()
internal val tagKeys=mapOf("title" to "TITLE","artist" to "ARTIST","album" to "ALBUM","album_artist" to "ALBUMARTIST","composer" to "COMPOSER","genre" to "GENRE","year" to "DATE","track" to "TRACKNUMBER")

fun File.gain():Float = runCatching{
    val db=TagLib.getMetadataPropertyValues(descriptor(),"REPLAYGAIN_TRACK_GAIN")?.firstOrNull()?.trim()?.substringBefore(" ")?.toDoubleOrNull()?:return 1f
    Math.pow(10.0,db/20).toFloat().coerceIn(.01f,1f)
}.getOrDefault(1f)
