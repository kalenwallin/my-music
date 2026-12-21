package com.kalenwallin.mymusic

import android.content.*
import android.media.*
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import com.kyant.taglib.Picture
import com.kyant.taglib.TagLib
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer

internal fun File.descriptor(mode:Int=ParcelFileDescriptor.MODE_READ_ONLY)=ParcelFileDescriptor.open(this,mode).detachFd()
internal val tagKeys=mapOf("title" to "TITLE","artist" to "ARTIST","album" to "ALBUM","album_artist" to "ALBUMARTIST","composer" to "COMPOSER","genre" to "GENRE","year" to "DATE","track" to "TRACKNUMBER")

fun File.gain():Float = runCatching{
    val db=TagLib.getMetadataPropertyValues(descriptor(),"REPLAYGAIN_TRACK_GAIN")?.firstOrNull()?.trim()?.substringBefore(" ")?.toDoubleOrNull()?:return 1f
    Math.pow(10.0,db/20).toFloat().coerceIn(.01f,1f)
}.getOrDefault(1f)

private fun clip(source:File,target:File,start:Long,end:Long){
    require(start>=0 && end>start)
    val input=MediaExtractor()
    try{
        input.setDataSource(source.path)
        val stream=(0 until input.trackCount).first{ input.getTrackFormat(it).getString(MediaFormat.KEY_MIME)=="audio/mp4a-latm" }
        input.selectTrack(stream)
        input.seekTo(start,MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
        val output=MediaMuxer(target.path,MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        try{
            val index=output.addTrack(input.getTrackFormat(stream))
            output.start()
            val buffer=ByteBuffer.allocateDirect(1024*1024)
            val info=MediaCodec.BufferInfo()
            var base=-1L
            while(input.sampleTime in 0 until end){
                if(input.sampleTime>=start){
                    if(base<0)base=input.sampleTime
                    val size=input.readSampleData(buffer,0)
                    if(size<0)break
                    info.set(0,size,input.sampleTime-base,MediaCodec.BUFFER_FLAG_KEY_FRAME)
                    output.writeSampleData(index,buffer,info)
                }
                if(!input.advance())break
            }
            check(base>=0)
            output.stop()
        }finally{output.release()}
    }finally{input.release()}
}

fun Music.exportTrack(c:JSONObject){
    val source=files.getValue(c.getString("name"))
    val trim=c.has("end")
    val extension=if(trim)"m4a" else source.extension
    val file=File.createTempFile("track-","."+extension,cacheDir)
    try{
        if(trim)clip(source,file,c.getLong("start")*1000,c.getLong("end")*1000)
        else source.copyTo(file,true)
        val tags=TagLib.getMetadata(file.descriptor(),false)?.propertyMap ?: error("Unsupported format")
        val values=c.optJSONObject("value")
        if(values!=null){
            for((field,key) in tagKeys){
                if(!values.has(field))continue
                val value=values.getString(field)
                if(value.isBlank())tags.remove(key) else tags[key]=arrayOf(value)
            }
            check(TagLib.savePropertyMap(file.descriptor(ParcelFileDescriptor.MODE_READ_WRITE),tags))
            val mark=covers[c.getString("name")]
            val art=artwork(c.getString("name"))
            if(mark=="none"||art!=null){
                val pictures=if(art==null)emptyArray() else arrayOf(Picture(art,"","Front Cover",imageType(art)!!))
                if(!TagLib.savePictures(file.descriptor(ParcelFileDescriptor.MODE_READ_WRITE),pictures))
                    android.util.Log.w("MyMusic","This format kept its original artwork")
            }
            check(TagLib.getAudioProperties(file.descriptor())!=null)
        }
        val record=ContentValues().apply{
            put("relative_path","Music/MyMusic/")
            put("_display_name",source.nameWithoutExtension+(if(trim)" (clip)." else " (copy).")+extension)
            put("mime_type",if(trim)"audio/mp4" else contentResolver.getType(ContentUris.withAppendedId(library,c.getLong("name"))))
            put("is_pending",1)
        }
        val dest=contentResolver.insert(library,record)!!
        try{
            contentResolver.openOutputStream(dest)!!.use{out->file.inputStream().use{it.copyTo(out)}}
            contentResolver.update(dest,ContentValues().apply{put("is_pending",0)},null,null)
        }catch(e:Exception){
            contentResolver.delete(dest,null,null)
            throw e
        }
    }finally{file.delete()}
}
