package com.kalenwallin.mymusic

import android.media.AudioFormat
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.os.Build
import com.kyant.taglib.AudioPropertiesReadStyle
import com.kyant.taglib.TagLib
import org.json.JSONObject
import java.io.File

// Song info reads what MediaStore leaves out straight from the file: audio properties,
// the codec, and the tags MyMusic does not index. Each source fails on its own.
fun songDetails(file:File):JSONObject{
  val out=JSONObject().put("size",file.length())
  runCatching{
    TagLib.getAudioProperties(file.descriptor(),AudioPropertiesReadStyle.Average)?.let{
      if(it.bitrate>0)out.put("bitrate",it.bitrate)
      if(it.sampleRate>0)out.put("sampleRate",it.sampleRate)
      if(it.channels>0)out.put("channels",it.channels)
    }
  }
  runCatching{
    val tags=TagLib.getMetadata(file.descriptor(),false)?.propertyMap?:return@runCatching
    for((key,name) in listOf("LYRICIST" to "lyricist","DISCNUMBER" to "disc","TRACKNUMBER" to "track","COMMENT" to "comment",
      "REPLAYGAIN_TRACK_GAIN" to "trackGain","REPLAYGAIN_ALBUM_GAIN" to "albumGain")){
      tags[key]?.map{it.trim()}?.filter{it.isNotEmpty()}?.takeIf{it.isNotEmpty()}?.let{out.put(name,it.joinToString("; "))}
    }
  }
  runCatching{
    val extractor=MediaExtractor()
    try{
      extractor.setDataSource(file.path)
      val format=(0 until extractor.trackCount).map{extractor.getTrackFormat(it)}
        .firstOrNull{it.getString(MediaFormat.KEY_MIME)?.startsWith("audio/")==true}?:return@runCatching
      out.put("codec",format.getString(MediaFormat.KEY_MIME))
      if(format.containsKey("bits-per-sample"))out.put("bits",format.getInteger("bits-per-sample"))
      else if(format.containsKey(MediaFormat.KEY_PCM_ENCODING))when(format.getInteger(MediaFormat.KEY_PCM_ENCODING)){
        AudioFormat.ENCODING_PCM_8BIT->8
        AudioFormat.ENCODING_PCM_16BIT->16
        AudioFormat.ENCODING_PCM_24BIT_PACKED->24
        AudioFormat.ENCODING_PCM_32BIT,AudioFormat.ENCODING_PCM_FLOAT->32
        else->null
      }?.let{out.put("bits",it)}
      if(!out.has("sampleRate")&&format.containsKey(MediaFormat.KEY_SAMPLE_RATE))out.put("sampleRate",format.getInteger(MediaFormat.KEY_SAMPLE_RATE))
      if(!out.has("channels")&&format.containsKey(MediaFormat.KEY_CHANNEL_COUNT))out.put("channels",format.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
    }finally{extractor.release()}
  }
  if(!out.has("bits")||!out.has("bitrate"))runCatching{
    val reader=MediaMetadataRetriever()
    try{
      reader.setDataSource(file.path)
      if(!out.has("bitrate"))reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)?.toIntOrNull()?.takeIf{it>0}?.let{out.put("bitrate",(it+500)/1000)}
      if(!out.has("bits")&&Build.VERSION.SDK_INT>=31)
        reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITS_PER_SAMPLE)?.toIntOrNull()?.takeIf{it>0}?.let{out.put("bits",it)}
    }finally{reader.release()}
  }
  return out
}
