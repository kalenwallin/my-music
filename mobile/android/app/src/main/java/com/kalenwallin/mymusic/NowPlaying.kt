package com.kalenwallin.mymusic

import android.app.*
import android.content.*
import android.graphics.*
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.net.Uri
import android.os.Bundle
import android.widget.RemoteViews
import java.util.concurrent.Executors

class NowPlaying(private val service:Music){
    private val worker=Executors.newSingleThreadExecutor()
    private var current:String?=null
    private var cover:Bitmap?=null
    private var scheme=Scheme.default
    private var last:List<Any?>?=null
    private var closed=false
    private val manager=service.getSystemService(NotificationManager::class.java)
    companion object {
        private val defaultAccent=0xff65ffac.toInt()
    }
    fun close(){closed=true;worker.shutdownNow()}
    // Posts the notification again after the user swiped it away, though nothing in it changed.
    fun restore(){last=null;update()}
    // Without album art there are no art colours, so a favorite's heart uses the app's accent colour.
    private fun accent()=runCatching{Color.parseColor(service.settings.optString("accent"))}.getOrDefault(defaultAccent)
    // Blended unless another style was chosen. The service posts its first notification before the settings are loaded.
    private fun style()=runCatching{service.settings.optString("notificationLogo")}.getOrDefault("").ifEmpty{"Blended"}
    private fun colors()=if(style()=="Blended")scheme.blended(night()) else scheme
    // The bars of the logo: white, or the colour of the notification's buttons or background. A colour that
    // would vanish into the logo's tile gives way to the other one.
    private fun logo()=when(style()){
        "Blended"->colors().primary
        "Foreground"->if(scheme.vanishes(scheme.primary,night()))scheme.background else scheme.primary
        "Background"->if(scheme.vanishes(scheme.background,night()))scheme.primary else scheme.background
        else->Color.WHITE
    }
    private fun night()=service.resources.configuration.isNightModeActive
    private fun action(op:String):PendingIntent=PendingIntent.getService(service,0,
        Intent(service,Music::class.java).setAction(op),PendingIntent.FLAG_IMMUTABLE)
    fun build(title:String,artist:String,album:String,liked:Boolean,playing:Boolean,upcoming:List<String> = emptyList()):Notification{
        val scheme=colors()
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
            // Text and buttons take the art's colours; the heart is outlined, or filled for a favorite.
            setTextColor(R.id.song,scheme.primary)
            setTextColor(R.id.artist,scheme.secondary)
            val buttons=listOf(R.id.np_prev,R.id.np_play,R.id.np_next,R.id.np_close)+(if(big)listOf(R.id.np_rewind,R.id.np_forward) else emptyList())
            for(button in buttons)setInt(button,"setColorFilter",scheme.primary)
            setInt(R.id.np_heart,"setColorFilter",if(liked&&this@NowPlaying.scheme==Scheme.default)accent() else scheme.primary)
            if(big){
                setTextColor(R.id.up_label,scheme.primary)
                setTextColor(R.id.up_first,scheme.secondary)
                setTextColor(R.id.up_second,scheme.secondary)
                setInt(R.id.up_divider,"setBackgroundColor",scheme.primary and 0x00ffffff or 0x19000000)
            }
            setContentDescription(R.id.np_heart,if(liked)"Unfavorite" else "Favorite")
            for((button,op) in mapOf(R.id.np_heart to "heart",R.id.np_prev to "prev",R.id.np_play to "play",R.id.np_next to "next",R.id.np_close to "close"))
                setOnClickPendingIntent(button,action(op))
        }
        return Notification.Builder(service,"music")
            .setSmallIcon(Icon.createWithResource(service,R.drawable.np_wave).setTint(logo())).setShowWhen(false)
            .setOnlyAlertOnce(true).setOngoing(true).setColorized(true).setColor(scheme.background)
            // Samsung shows the launcher icon unless asked for the small icon, which it colours to match the art.
            .addExtras(Bundle().apply{putBoolean("android.showSmallIcon",true)})
            .apply{if(android.os.Build.VERSION.SDK_INT>=31)setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)}
            .setSubText(album.ifBlank{null}).setContentTitle(title).setContentText(artist)
            .setCustomContentView(views(false)).setCustomBigContentView(views(true))
            // Android 14 lets the user swipe away an ongoing notification; the service brings it
            // back while music plays.
            .setDeleteIntent(action("dismissed"))
            // A tap opens Now playing, whichever page the app was on.
            .setContentIntent(PendingIntent.getActivity(service,0,
                Intent(Intent.ACTION_VIEW,Uri.parse(MainActivity.NOW_PLAYING),service,MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE)).build()
    }
    fun update(){
        if(closed)return
        val key=service.id
        val mark=service.covers[key]
        val art="$key#$mark"
        if(current!=art){
            current=art;cover=null;scheme=Scheme.default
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
                    val theme=runCatching{Scheme.from(bitmap)}.getOrDefault(Scheme.default)
                    service.main.post{if(!closed&&art==current){cover=bitmap;scheme=theme;update()}}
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
        val order=service.playbackOrder()
        val upcoming=(1..2).mapNotNull{offset->
            val repeat=service.settings.optString("repeat")
            val i=order.at(if(repeat=="One")0 else offset,wrap=repeat=="All")
            if(i<0)return@mapNotNull null
            val next=ids.optString(i)
            val edit=service.db.optJSONObject("tags")?.optJSONObject(next)
            val track=service.info[next]
            val song=(edit?.optString("title")?:track?.optString("title")).orEmpty()
                .ifBlank{service.files[next]?.nameWithoutExtension?:"Unavailable track"}
            val by=(edit?.optString("artist")?:track?.optString("artist")).orEmpty()
            if(by.isBlank()||by=="<unknown>")song else "$song  ·  $by"
        }
        val state=listOf(key,title,artist,album,liked,service.playing,cover,colors(),upcoming,accent(),logo())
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
