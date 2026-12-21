package com.kalenwallin.mymusic

import android.app.*
import android.content.*
import android.graphics.*
import android.media.MediaMetadata
import android.widget.RemoteViews
import java.util.concurrent.Executors

class NowPlaying(private val service:Music){
    private val worker=Executors.newSingleThreadExecutor()
    private var current:String?=null
    private var cover:Bitmap?=null
    private var background=defaultBackground
    private var last:List<Any?>?=null
    private var closed=false
    private val manager=service.getSystemService(NotificationManager::class.java)
    companion object {
        private val defaultBackground=0xff101719.toInt()
        private val defaultAccent=0xff65ffac.toInt()
        // A dark background from the strongest hue cluster, weighting colourful midtones over borders and text.
        fun palette(art:Bitmap):Int{
            val weights=FloatArray(24)
            val hsv=FloatArray(3)
            var brightness=0f
            var samples=0
            for(y in 0 until art.height step 4)for(x in 0 until art.width step 4){
                Color.colorToHSV(art.getPixel(x,y),hsv)
                brightness+=hsv[2]; samples++
                val w=hsv[1]*hsv[1]*hsv[2]*(1.2f-hsv[2])
                weights[((hsv[0]+7.5f)/15).toInt()%24]+=w
            }
            val bin=weights.indices.maxByOrNull{weights[it]}?:0
            val value=(.012f+.145f*brightness/samples).coerceIn(.031f,.16f)
            if(weights[bin]<1f)return Color.HSVToColor(floatArrayOf(0f,0f,value))
            return Color.HSVToColor(floatArrayOf(bin*15f,1f,value))
        }
    }
    fun close(){closed=true;worker.shutdownNow()}
    // A favorite gets a filled heart in the app's accent color, like the player screen.
    private fun accent()=runCatching{Color.parseColor(service.settings.optString("accent"))}.getOrDefault(defaultAccent)
    private fun action(op:String):PendingIntent=PendingIntent.getService(service,0,
        Intent(service,Music::class.java).setAction(op),PendingIntent.FLAG_IMMUTABLE)
    fun build(title:String,artist:String,album:String,liked:Boolean,playing:Boolean,upcoming:List<String> = emptyList()):Notification{
        fun views(big:Boolean)=RemoteViews(service.packageName,if(big)R.layout.player_large else R.layout.player_small).apply{
            setTextViewText(R.id.song,title)
            setTextViewText(R.id.artist,artist)
            if(big){
                setTextViewText(R.id.up_first,upcoming.getOrNull(0)?:"--- End of the current queue is reached ---")
                setTextViewText(R.id.up_second,upcoming.getOrNull(1)?:"----")
                setOnClickPendingIntent(R.id.np_rewind,action("rewind"))
                setOnClickPendingIntent(R.id.np_forward,action("forward"))
            }
            if(cover!=null)setImageViewBitmap(R.id.cover,cover) else setImageViewResource(R.id.cover,R.drawable.mymusic)
            setImageViewResource(R.id.np_play,if(playing)R.drawable.np_pause else R.drawable.np_play)
            setContentDescription(R.id.np_play,if(playing)"Pause" else "Play")
            setImageViewResource(R.id.np_heart,if(liked)R.drawable.np_liked else R.drawable.np_heart)
            setInt(R.id.np_heart,"setColorFilter",if(liked)accent() else Color.WHITE)
            setContentDescription(R.id.np_heart,if(liked)"Remove favorite" else "Favorite")
            for((button,op) in mapOf(R.id.np_heart to "heart",R.id.np_prev to "prev",R.id.np_play to "play",R.id.np_next to "next",R.id.np_close to "close"))
                setOnClickPendingIntent(button,action(op))
        }
        return Notification.Builder(service,"music")
            .setSmallIcon(R.drawable.np_wave).setShowWhen(false)
            .setOnlyAlertOnce(true).setOngoing(true).setColorized(true).setColor(background)
            .apply{if(android.os.Build.VERSION.SDK_INT>=31)setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)}
            .setSubText(album.ifBlank{null}).setContentTitle(title).setContentText(artist)
            .setCustomContentView(views(false)).setCustomBigContentView(views(true))
            .setContentIntent(PendingIntent.getActivity(service,0,Intent(service,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE)).build()
    }
    fun update(){
        if(closed)return
        val key=service.id
        val mark=service.covers[key]
        val art="$key#$mark"
        if(current!=art){
            current=art;cover=null;background=defaultBackground
            if(key.isNotEmpty()&&mark!="none")worker.execute{
                val bitmap=runCatching{
                    val custom=service.artwork(key)
                    (if(custom!=null){
                        val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true}
                        BitmapFactory.decodeByteArray(custom,0,custom.size,bounds)
                        var sample=1
                        while(minOf(bounds.outWidth,bounds.outHeight)/(sample*2)>=240)sample*=2
                        BitmapFactory.decodeByteArray(custom,0,custom.size,BitmapFactory.Options().apply{inSampleSize=sample})!!
                    }else{
                        val uri=ContentUris.withAppendedId(service.library,key.toLong())
                        service.contentResolver.loadThumbnail(uri,android.util.Size(240,240),null)
                    }).copy(Bitmap.Config.ARGB_8888,false)
                }.getOrNull()
                if(bitmap!=null){
                    val theme=palette(bitmap)
                    service.main.post{if(!closed&&art==current){cover=bitmap;background=theme;update()}}
                }
            }
        }
        val tags=service.db.optJSONObject("tags")?.optJSONObject(key)
        val row=service.info[key]
        fun tag(field:String)=tags?.optString(field)?:row?.optString(field).orEmpty()
        val title=tag("title").ifBlank{service.files[key]?.nameWithoutExtension?:"MyMusic"}
        val artist=tag("artist").takeUnless{it=="<unknown>"}.orEmpty()
        val album=tag("album")
        val liked=service.isFavorite()
        val ids=service.ids
        val upcoming=(1..2).mapNotNull{offset->
            val i=service.index+offset
            val next=when{
                ids.length()==0->return@mapNotNull null
                service.settings.optString("repeat")=="One"->key
                service.settings.optString("repeat")=="All"->ids.optString(i%ids.length())
                i<ids.length()->ids.optString(i)
                else->return@mapNotNull null
            }
            val edit=service.db.optJSONObject("tags")?.optJSONObject(next)
            val track=service.info[next]
            val song=(edit?.optString("title")?:track?.optString("title")).orEmpty()
                .ifBlank{service.files[next]?.nameWithoutExtension?:"Unavailable track"}
            val by=(edit?.optString("artist")?:track?.optString("artist")).orEmpty()
            if(by.isBlank()||by=="<unknown>")song else "$song  ·  $by"
        }
        val state=listOf(key,title,artist,album,liked,service.playing,cover,upcoming,accent())
        if(last==state)return
        last=state
        service.session.setMetadata(MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE,title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST,artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM,album)
            .putLong(MediaMetadata.METADATA_KEY_DURATION,row?.optLong("duration")?:0)
            .apply{cover?.let{putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART,it)}}.build())
        manager.notify(34,build(title,artist,album,liked,service.playing,upcoming))
    }
}
