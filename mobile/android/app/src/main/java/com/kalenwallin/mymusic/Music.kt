package com.kalenwallin.mymusic

import android.app.*
import android.content.*
import android.media.*
import android.media.audiofx.LoudnessEnhancer
import android.media.session.*
import android.os.*
import android.provider.MediaStore
import android.net.Uri
import android.util.AtomicFile
import fi.iki.elonen.NanoHTTPD
import org.json.*
import java.io.*
import java.util.concurrent.FutureTask
import java.util.concurrent.ConcurrentHashMap

class Music:Service(){
 val main=Handler(Looper.getMainLooper())
 // hidden: songs the scan left out because Settings excludes their folders.
 private data class LibrarySnapshot(
   val files:Map<String,File>, val info:Map<String,JSONObject>, val tracks:String, val revision:Long,
   val hidden:Set<String>
 )
 @Volatile private var snapshot=LibrarySnapshot(emptyMap(),emptyMap(),"[]",System.currentTimeMillis(),emptySet())
 // Settings → Library → Excluded folders, paths relative to shared storage.
 @Volatile private var excluded=emptyList<String>()
 // The date each song was added, in seconds: from Musicolet, else Android's when MyMusic first saw the song.
 // Android can reset its own when a file is edited or replaced.
 @Volatile private var added=emptyMap<String,Long>()
 val files get()=snapshot.files
 /** The song's length in ms, or 0 when Android could not read it, as for a damaged file. */
 fun duration(song:String)=snapshot.info[song]?.optString("duration")?.toLongOrNull()?:0L
 val library=MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
 val card by lazy{NowPlaying(this)}
 val info get()=snapshot.info
 // Artwork edits: "none" hides the art, any other mark versions a picture in filesDir/artwork.
 val covers=ConcurrentHashMap<String,String>()
 @Volatile private var libraryReady=false
 private val gainFill by lazy{GainFill(this)}
 private val scanner=java.util.concurrent.Executors.newSingleThreadExecutor()
 private val refresh=Runnable {
   scanner.execute {
     runCatching { scan() }.onFailure { android.util.Log.w("MyMusic","Automatic scan failed",it) }
   }
 }
 private fun scheduleScan(){
   main.removeCallbacks(refresh)
   main.postDelayed(refresh,750)
 }
 private val observer=object:android.database.ContentObserver(main){
   override fun onChange(selfChange:Boolean){
     if(libraryReady && settings.optBoolean("scanOnChange",true))scheduleScan()
   }
 }
 lateinit var db:JSONObject
 lateinit var disk:AtomicFile
 val writer=java.util.concurrent.Executors.newSingleThreadExecutor()
 var playing=false
 var mac=false
 var pos=0
 var serial=0
 var version=(System.currentTimeMillis()%1000000000L).toInt()
 var mp:MediaPlayer?=null
 var prepared=false
 lateinit var session:MediaSession
 lateinit var server:Server
 val name get()=db.optString("active")
 val queue get()=db.getJSONObject("queues").optJSONObject(name)
 val ids get()=queue?.getJSONArray("ids")?:JSONArray()
 val index get()=queue?.optInt("index")?:0
 val id get()=ids.optString(index)
 fun playbackOrder(q:JSONObject?=queue):PlaybackOrder{
   val tracks=q?.optJSONArray("ids")?:JSONArray()
   val favorites=if(q?.optBoolean("favoritesOnly")==true){
     val list=db.getJSONObject("lists").optJSONArray("Favorites")?:JSONArray()
     (0 until list.length()).mapTo(HashSet()){list.optString(it)}
   }else null
   // Queues keep songs from excluded folders, so including the folder again restores them.
   val hidden=snapshot.hidden
   return PlaybackOrder(tracks.length(),q?.optInt("index")?:0){
     val id=tracks.optString(it)
     (favorites==null||id in favorites) && id !in hidden
   }
 }
 // Reconcile after filtering, changing Favorites or editing a queue. Never restart a retained song.
 fun reconcile(q:JSONObject?):Boolean{
   if(q==null)return false
   val target=playbackOrder(q).at()
   if(target==q.optInt("index"))return false
   q.put("index",target).put("pos",0)
   if(q===queue)pos=0
   return true
 }
 // After Favorites change or a folder is excluded, move queues off songs they no longer play.
 fun reconcileQueues():Boolean{
   val qs=db.getJSONObject("queues")
   var moved=false
   for(k in qs.keys()){
     val q=qs.getJSONObject(k)
     if(reconcile(q)){moved=true;if(q===queue)load()}
   }
   return moved
 }
 // Remove a deleted song from playlists, queues and saved edits. Play counts and history stay.
 // If it was the current song, the queue moves on to the next one.
 fun forgetSong(song:String){
   capture()
   fun without(a:JSONArray)=JSONArray((0 until a.length()).map{a.getString(it)}.filter{it!=song})
   val lists=db.getJSONObject("lists")
   for(k in lists.keys().asSequence().toList())lists.put(k,without(lists.getJSONArray(k)))
   val qs=db.getJSONObject("queues")
   var reload=false
   for(k in qs.keys()){
     val q=qs.getJSONObject(k)
     val old=q.getJSONArray("ids")
     val at=q.optInt("index")
     val kept=without(old)
     if(kept.length()!=old.length()){
       val current=old.optString(at)==song
       var next=(0 until minOf(at,old.length())).count{old.getString(it)!=song}
       val ended=next>=kept.length()
       if(ended)next=0
       q.put("ids",kept).put("index",next)
       if(current){
         q.put("pos",0)
         if(q===queue){
           pos=0;reload=true
           if(ended&&settings.optString("repeat")!="All")playing=false
         }
       }
     }
     if(reconcile(q)&&q===queue)reload=true
   }
   for(k in listOf("tags","gains","added"))db.optJSONObject(k)?.remove(song)
   added=added-song
   artworkFile(song).delete()
   indexCovers()
   if(reload)load()
   version++;save();card.update()
 }
 // Queues the state for Android's next Google backup pass. See StateBackup.
 private val cloud by lazy{android.app.backup.BackupManager(this)}
 var lastBackup=""
 fun backup(data:String){
   val today=java.time.LocalDate.now().toString()
   if(today==lastBackup)return
   val dir=File(getExternalFilesDir(null),"snapshots")
   dir.mkdirs()
   val file=AtomicFile(File(dir,"$today.json"))
   if(!file.baseFile.exists()){
     val out=file.startWrite()
     try{out.write(data.toByteArray());file.finishWrite(out)}catch(e:Exception){file.failWrite(out);return}
   }
   lastBackup=today
   dir.listFiles()?.filter{it.name.matches(Regex("[0-9-]+[.]json"))}?.sortedByDescending{it.name}?.drop(14)?.forEach{it.delete()}
 }
 fun indexCovers(){
   val tags=db.optJSONObject("tags")?:JSONObject()
   val marks=HashMap<String,String>()
   for(k in tags.keys())tags.optJSONObject(k)?.optString("artwork")?.takeIf{it.isNotEmpty()}?.let{marks[k]=it}
   covers.keys.retainAll(marks.keys)
   covers.putAll(marks)
 }
 fun artworkFile(key:String)=File(filesDir,"artwork/$key")
 fun artwork(key:String):ByteArray?{
   val mark=covers[key]
   if(mark==null||mark=="none")return null
   return runCatching{artworkFile(key).readBytes()}.getOrNull()?.takeIf{imageType(it)!=null}
 }
 fun save(){
   val data=db.toString()
   writer.execute{
     val out=disk.startWrite()
     try{out.write(data.toByteArray());disk.finishWrite(out);runCatching{backup(data)};cloud.dataChanged()}catch(e:Exception){disk.failWrite(out)}
   }
 }
 @Synchronized fun scan(forceRefresh:Boolean=false){
   val folders=excluded
   val files=HashMap<String,File>()
   val info=HashMap<String,JSONObject>()
   val hidden=HashSet<String>()
   val list=JSONArray()
   val fields=arrayOf("_id","_data","title","artist","album","album_artist","composer","genre","year","track","duration","date_added","mime_type","date_modified")
   contentResolver.query(library,fields,null,null,"title COLLATE NOCASE, _id")!!.use{c->
     while(c.moveToNext()){
       val f=File(c.getString(1))
       val key=c.getString(0)
       val path=f.path.removePrefix("/storage/emulated/0/")
       if(isExcluded(path,folders)){hidden.add(key);continue}
       files[key]=f
       val row=JSONObject().put("id",key).put("path",path)
       for(i in 2 until fields.size)row.put(fields[i],c.getString(i)?:"")
       added[key]?.let{row.put("date_added",it.toString())}
       info[key]=row
       list.put(row)
     }
   }
   val tracks=list.toString()
   val skip=hidden!=snapshot.hidden
   if(forceRefresh || tracks!=snapshot.tracks || skip){
     snapshot=LibrarySnapshot(files,info,tracks,snapshot.revision+1,hidden)
     if(libraryReady)main.post{
       if(skip && reconcileQueues()){version++;save()}
       report()
       gainFill.update()
     }
   }
   if(libraryReady && info.keys.any{it !in added})main.post{if(rememberDates())save()}
 }
 private fun excludedFolders(settings:JSONObject?):List<String>{
   val list=settings?.optJSONArray("excluded")?:return emptyList()
   return (0 until list.length()).map{list.optString(it)}.filter{it.isNotEmpty()}
 }
 // Rescan when Settings changes the excluded folders, so their songs leave or rejoin the library.
 private fun readExcluded(){
   val next=excludedFolders(settings)
   if(next==excluded)return
   excluded=next
   if(libraryReady)scheduleScan()
 }
 private fun addedDates(state:JSONObject):Map<String,Long>{
   val dates=state.optJSONObject("added")?:return emptyMap()
   return dates.keys().asSequence().associateWith{dates.optLong(it)}.filterValues{it>0}
 }
 // Keep the date of songs seen for the first time. Returns whether there were any.
 private fun rememberDates():Boolean{
   val dates=db.optJSONObject("added")?:JSONObject().also{db.put("added",it)}
   var found=false
   for((key,row) in info){
     val date=row.optLong("date_added")
     if(date>0&&!dates.has(key)){dates.put(key,date);found=true}
   }
   if(found)added=addedDates(db)
   return found
 }
 // One-time import of added.json, which tools/dates.py makes from a Musicolet backup.
 private fun importDates(){
   val seed=File(getExternalFilesDir(null),"added.json")
   if(db.has("datesImported")||!seed.exists())return
   val src=runCatching{JSONObject(seed.readText())}.getOrElse{android.util.Log.w("MyMusic","Date import failed",it);return}
   val dates=db.optJSONObject("added")?:JSONObject().also{db.put("added",it)}
   for((key,file) in files){
     val date=src.optLong(file.path.removePrefix("/storage/emulated/0/"))
     if(date>0)dates.put(key,date)
   }
   db.put("datesImported",true)
   added=addedDates(db)
   save()
   scan()
 }
 fun readState():JSONObject{
   disk=AtomicFile(File(filesDir,"state.json"))
   return if(disk.baseFile.exists())JSONObject(String(disk.readFully())) else JSONObject("""{"lists":{},"counts":{},"tags":{},"queues":{},"recent":{},"settings":{}}""")
 }
 fun importData(state:JSONObject){
   db=state
   val seed=File(getExternalFilesDir(null),"import.json")
   if(seed.exists()&&!db.has("migration")){
     db.put("counts",JSONObject())
     val src=JSONObject(seed.readText())
     val paths=files.entries.associate{it.value.path.removePrefix("/storage/emulated/0/") to it.key}
     val missing=JSONArray()
     fun match(path:String)=paths[path]?:run{missing.put(path);"missing:$path"}
     val counts=src.getJSONObject("counts")
     for(path in counts.keys())db.getJSONObject("counts").put(match(path),counts.getInt(path))
     val lists=src.getJSONObject("lists")
     for(n in lists.keys()){
       val a=lists.getJSONArray(n)
       db.getJSONObject("lists").put(n,JSONArray((0 until a.length()).map{match(a.getString(it))}))
     }
     db.put("migration",missing)
     save()
   }
   indexCovers()
   pos=queue?.optInt("pos")?:0
   val snapshot=db.toString();writer.execute{runCatching{backup(snapshot)}}
 }
 val settings get()=db.getJSONObject("settings")
 val audio by lazy{getSystemService(AudioManager::class.java)}
 // Set when an alarm, timer or call takes focus for a while, so playback resumes when it hands focus back.
 var interrupted=false
 val focus=AudioManager.OnAudioFocusChangeListener{
   if(!mac)when(it){
     AudioManager.AUDIOFOCUS_LOSS_TRANSIENT,AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK->if(playing){capture();playing=false;interrupted=true;load();save()}
     AudioManager.AUDIOFOCUS_LOSS->if(playing||interrupted)toggle(false)
     AudioManager.AUDIOFOCUS_GAIN->if(interrupted&&!playing)toggle(true)
   }
 }
 var error=""
 fun capture(){if(prepared)pos=mp!!.currentPosition;queue?.put("pos",pos)}
 fun report(){
   MusicTile.update(playing)
   card.update()
   session.setPlaybackState(PlaybackState.Builder().setActions(823L or 512L).setState(if(playing)3 else 2,pos.toLong(),1f).build())
 }
 // The track gain from Read/Calculate RG, else the song file's tag.
 fun trackVolume(song:String)=db.optJSONObject("gains")?.optJSONObject(song)?.takeIf{it.has("track")}?.let{volume(it.optDouble("track"),gainTarget)}
   ?:files[song]?.gain(gainTarget)?:1f
 private val gainTarget get()=settings.optDouble("gainTarget",GAIN_TARGET)
 var tail:MediaPlayer?=null
 var gain=1f
 var previousGain=1f
 var blending=false
 var blendStart=0L
 var checkpoint=0L
 val monitor=object:Runnable{
   override fun run(){
     if(playing && prepared && !mac){
       val p=mp!!
       val now=SystemClock.elapsedRealtime()
       val remaining=p.duration-p.currentPosition
       val fade=settings.optInt("fade")*1000
       if(now-checkpoint>30000){capture();save();checkpoint=now}
       val fades=fade>0 && p.duration>2*fade
       // Checked again every time, so changes to the queue, repeat or favorites replace the prepared song.
       prepareNext(if(tail==null && !fades && remaining<=15000 && settings.optBoolean("gapless",true))following() else -1)
       if(tail!=null){
         val ratio=((now-blendStart).toFloat()/maxOf(fade,1)).coerceIn(0f,1f)
         p.setVolume(gain*ratio,gain*ratio)
         tail?.setVolume(previousGain*(1-ratio),previousGain*(1-ratio))
         if(ratio>=1f){tail?.release();tail=null}
       }else if(fades && remaining in 200..fade && (playbackOrder().at(1)>=0||settings.optString("repeat") in listOf("All","One"))){
         p.setOnCompletionListener(null)
         previousGain=gain;tail=p;mp=null;prepared=false;blending=true
         step(1,true)
         blending=false
       }
     }
     main.postDelayed(this,if(tail!=null)40 else 240)
   }
 }
 // Gapless playback: the next song, prepared near the end of the current one. Android starts it the
 // moment the current one ends, then step() takes it over.
 private class Upcoming(val song:String,val player:MediaPlayer){var ready=false}
 private var upcoming:Upcoming?=null
 // A song whose file is being overwritten. Don't open it early.
 private var held=""
 fun hold(song:String){held=song;if(song.isNotEmpty()&&upcoming?.song==song)dropNext()}
 // The queue position that plays when the current song ends, or -1 when playback stops there.
 private fun following():Int{
   val repeat=settings.optString("repeat")
   return playbackOrder().at(if(repeat=="One")0 else 1,wrap=repeat=="All")
 }
 private fun dropNext(){
   val next=upcoming?:return
   upcoming=null
   runCatching{mp?.setNextMediaPlayer(null)}
   next.player.release()
 }
 private fun prepareNext(at:Int){
   val song=if(at<0)"" else ids.optString(at).takeIf{it!=held}.orEmpty()
   if(song==upcoming?.song.orEmpty())return
   dropNext()
   if(song.isEmpty())return
   // If it can't be prepared it stays here unready, and the song loads normally when its turn comes.
   val next=Upcoming(song,newPlayer())
   upcoming=next
   runCatching{
     val volume=songGain(song)
     next.player.setVolume(volume,volume)
     next.player.setDataSource(this,ContentUris.withAppendedId(library,song.toLong()))
     next.player.setOnPreparedListener{
       if(next===upcoming)next.ready=runCatching{mp!!.setNextMediaPlayer(it)}.isSuccess
     }
     next.player.prepareAsync()
   }
 }
 private fun songGain(song:String)=if(settings.optBoolean("normalize"))trackVolume(song) else 1f
 // Apply a new track gain or target level without interrupting playback. A crossfade reads it on its next step.
 fun refreshGain(){
   if(mac||mp==null||!settings.optBoolean("normalize"))return
   gain=songGain(id)
   if(tail==null)runCatching{mp?.setVolume(gain,gain)}
   upcoming?.let{val volume=songGain(it.song);runCatching{it.player.setVolume(volume,volume)}}
 }
 // Volume → Boost. Every player shares one audio session, so one effect covers gapless playback and
 // crossfades too. It amplifies after the player's own volume, which can't exceed full scale, and limits peaks.
 private val audioSession by lazy{audio.generateAudioSessionId()}
 private var booster:LoudnessEnhancer?=null
 private fun applyBoost(){
   val level=boost(settings.optDouble("boost",0.0))
   if(level==0){booster?.release();booster=null;return}
   runCatching{
     val effect=booster?:LoudnessEnhancer(audioSession).also{booster=it}
     effect.setTargetGain(level)
     effect.enabled=true
   }.onFailure{
     android.util.Log.w("MyMusic","Volume boost unavailable",it)
     booster?.release();booster=null
   }
 }
 private fun newPlayer()=MediaPlayer().also{player->
   player.audioSessionId=audioSession
   player.setWakeMode(this,PowerManager.PARTIAL_WAKE_LOCK)
   player.setOnCompletionListener{if(it===mp)step(1,true)}
   player.setOnErrorListener{p,_,_->
     if(p===mp){playing=false;error="Cannot decode this track";release();report()}
     else upcoming?.takeIf{it.player===p}?.let{it.ready=false;runCatching{mp?.setNextMediaPlayer(null)}}
     true
   }
 }
 fun release(){dropNext();if(!blending){tail?.release();tail=null};mp?.release();mp=null;prepared=false}
 val preview=CutterPreview(this)
 // [next] is the prepared player of the song to load, which Android has already started.
 fun load(next:MediaPlayer?=null){
   preview.stop()
   reconcile(queue)
   if(id.isEmpty())playing=false
   release();serial++;error=""
   report()
   if(mac||id.isEmpty())interrupted=false
   if(mac||!playing||id.isEmpty()){if(!interrupted)audio.abandonAudioFocus(focus);return}
   if(audio.requestAudioFocus(focus,3,1)!=1){next?.release();playing=false;interrupted=false;error="Audio focus unavailable";report();return}
   interrupted=false
   applyBoost()
   try{
     val player=next?:newPlayer()
     mp=player
     gain=songGain(id)
     player.setVolume(gain,gain)
     if(next!=null){
       prepared=true
       next.start()
       // Setting the usual speed again could interrupt the sound.
       if(settings.optDouble("speed",1.0)!=1.0||settings.optDouble("pitch",1.0)!=1.0)applySpeed(next)
       return
     }
     player.setDataSource(this,ContentUris.withAppendedId(library,id.toLong()))
     player.setOnPreparedListener{
       if(it===mp){
         prepared=true
         if(pos>0)it.seekTo(pos)
         if(playing){
           if(tail!=null){it.setVolume(0f,0f);blendStart=SystemClock.elapsedRealtime()}
           it.start()
           applySpeed(it)
         }
       }
     }
     player.prepareAsync()
   }catch(e:Exception){release();playing=false;error="File unavailable";report()}
 }
 private fun applySpeed(p:MediaPlayer)=runCatching{p.playbackParams=p.playbackParams.setSpeed(settings.optDouble("speed",1.0).toFloat()).setPitch(settings.optDouble("pitch",1.0).toFloat())}
 fun toggle(on:Boolean){
   capture();playing=on&&id.isNotEmpty();interrupted=false
   load();save()
 }
 fun step(delta:Int,end:Boolean=false){
   if(id.isEmpty())return
   val repeat=settings.optString("repeat")
   if(end){
     val history=db.optJSONObject("history")?:JSONObject().also{db.put("history",it)}
     val date=java.time.LocalDate.now().toString()
     val daily=history.optJSONObject(date)?:JSONObject().also{history.put(date,it)}
     daily.put(id,daily.optInt(id)+1)
     val counts=db.getJSONObject("counts")
     counts.put(id,counts.optInt(id)+1)
     db.getJSONObject("recent").put(id,System.currentTimeMillis())
     version++
   }
   val order=playbackOrder()
   val offset=if(end&&repeat=="One")0 else delta
   val next=order.at(offset,wrap=true)
   playing=next>=0 && !(end&&order.at(offset)<0&&repeat!="All")
   queue!!.put("index",next).put("pos",0)
   pos=0
   val started=upcoming?.takeIf{end&&playing&&!mac&&it.ready&&it.song==id}
   if(started!=null)upcoming=null
   load(started?.player);save()
 }
 fun command(c:JSONObject):String{
   val op=c.optString("op")
   val n=c.optString("name")
   val lists=db.getJSONObject("lists")
   val qs=db.getJSONObject("queues")
   capture()
   when(op){
     "sync"->if(mac&&serial==c.optInt("serial")&&playing){
       pos=c.optInt("pos")
       if(c.optBoolean("end"))step(1,true)
       if(c.has("error")){playing=false;error=c.getString("error");report()}
     }
     "play"->if(!playing || !c.optBoolean("ensurePlaying"))toggle(!playing)
     "pause"->{preview.stop();if(playing||interrupted)toggle(false)}
     "next"->step(1)
     "prev"->step(-1)
     "seek"->{pos=c.getInt("pos").coerceAtLeast(0);queue?.put("pos",pos);if(prepared)mp!!.seekTo(pos);serial++;save()}
     "device"->{mac=c.getBoolean("mac");load()}
     "quit"->{toggle(false);main.postDelayed({stopSelf()},500)}
     "shortcut"->{
       val manager=getSystemService(android.content.pm.ShortcutManager::class.java)
       val kind=c.optString("kind","album")
       require(kind in setOf("album","artist","album_artist","composer","genre"))
       val link=Uri.parse("mymusic://$kind").buildUpon().appendQueryParameter("name",n).build()
       val shortcut=android.content.pm.ShortcutInfo.Builder(this,"$kind:$n")
         .setShortLabel(n)
         .setIcon(android.graphics.drawable.Icon.createWithResource(this,applicationInfo.icon))
         .setIntent(Intent(Intent.ACTION_VIEW,link,this,MainActivity::class.java)).build()
       if(!manager.isRequestPinShortcutSupported || !manager.requestPinShortcut(shortcut,null))
         return """{"failed":"Launcher could not pin this shortcut"}"""
     }
     "share","move","rename"->{
       val file=files.getValue(n)
       startActivity(Intent(this,FileAction::class.java).apply{
         addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
         if(op=="share") c.optJSONArray("ids")?.let{items->
           val keys=(0 until items.length()).map{items.getString(it)}.filter{it in files}
           putExtra("songs",keys.map{it.toLong()}.toLongArray())
         }
         putExtra("op",op);putExtra("id",n.toLong());putExtra("extension",file.extension);putExtra("value",c.optString("value"))
       })
     }
     "export"->{
       val title=c.getString("name").replace('/','_')
       val value=c.getString("value")
       writer.execute{
         val values=ContentValues().apply{
           put(MediaStore.MediaColumns.DISPLAY_NAME,title)
           put(MediaStore.MediaColumns.RELATIVE_PATH,"Download/MyMusic")
           put(MediaStore.MediaColumns.MIME_TYPE,when{title.endsWith(".m3u")->"audio/x-mpegurl";title.endsWith(".csv")->"text/csv";else->"application/json"})
         }
         runCatching{
           val uri=contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values)!!
           contentResolver.openOutputStream(uri)!!.bufferedWriter().use{it.write(value)}
         }.onFailure{main.post{error="Export failed"}}
       }
     }
     "volume"->audio.setStreamVolume(3,c.getInt("value"),0)
     "","state"->{}
     else->{
       if(c.has("version")&&version!=c.optInt("version"))return """{"conflict":true}"""
       when(op){
         "restore"->{
           val data=c.getJSONObject("value")
           for(k in listOf("lists","counts","queues","tags","settings","recent"))data.getJSONObject(k)
           // Keep the dates of songs the backup doesn't know.
           val dates=data.optJSONObject("added")?:JSONObject().also{data.put("added",it)}
           for((key,date) in added)if(!dates.has(key))dates.put(key,date)
           playing=false;release();db=data;indexCovers();readExcluded();gainFill.update()
           added=addedDates(db);scheduleScan()
           pos=queue?.optInt("pos")?:0;load()
         }
         "list"->{if(c.has("old"))lists.remove(c.getString("old"));if(c.has("ids"))lists.put(n,c.getJSONArray("ids"))else lists.remove(n)
           if(n=="Favorites"||c.optString("old")=="Favorites")reconcileQueues()
         }
         "filter-queue"->qs.optJSONObject(n)?.let{q->
           q.put("favoritesOnly",c.getBoolean("favoritesOnly"))
           val changed=reconcile(q)
           if(n==name && (changed || tail!=null))load()
         }
         "tags"->{
           val value=c.getJSONObject("value")
           val file=artworkFile(n)
           if(c.has("artwork")){
             val data=runCatching{android.util.Base64.decode(c.getString("artwork"),android.util.Base64.DEFAULT)}.getOrNull()
             val target=AtomicFile(file)
             val saved=data!=null&&imageType(data)!=null&&runCatching{
               file.parentFile!!.mkdirs()
               val out=target.startWrite()
               try{out.write(data);target.finishWrite(out)}catch(e:Exception){target.failWrite(out);throw e}
             }.isSuccess
             if(!saved)return """{"failed":"Could not save this image"}"""
             value.put("artwork",System.currentTimeMillis().toString())
           }else{
             val mark=value.optString("artwork")
             if(mark!="none"&&mark!=covers[n])value.remove("artwork")
             if(!value.has("artwork")||mark=="none")file.delete()
           }
           db.getJSONObject("tags").put(n,value)
           indexCovers()
         }
         "settings"->{
           val updated=c.getJSONObject("value")
           // Repeat and crossfade are read at the transition. Keep the current
           // decoder and the Mac playback serial intact for live policy changes.
           val audioChanged=settings.optDouble("speed",1.0)!=updated.optDouble("speed",1.0) ||
             settings.optDouble("pitch",1.0)!=updated.optDouble("pitch",1.0) ||
             settings.optBoolean("normalize")!=updated.optBoolean("normalize")
           val target=gainTarget
           db.put("settings",updated)
           readExcluded()
           gainFill.update()
           applyBoost()
           if(playing && audioChanged)load() else if(gainTarget!=target)refreshGain()
         }
         "delete"->{
           val names=c.optJSONArray("names")?.let{a->(0 until a.length()).map{a.getString(it)}}?:listOf(n)
           val active=name
           names.forEach{qs.remove(it)}
           if(active in names){db.remove("active");playing=false;pos=0;load()}
         }
         // Queue order in the Queues dialog. Queues missing from the list keep their place at the end.
         "arrange"->{
           val names=c.getJSONArray("names")
           val next=JSONObject()
           for(i in 0 until names.length())qs.optJSONObject(names.getString(i))?.let{next.put(names.getString(i),it)}
           for(k in qs.keys())if(!next.has(k))next.put(k,qs.get(k))
           db.put("queues",next)
         }
         "rename-queue"->{
           val old=c.getString("old")
           if(n.isNotBlank()&&qs.has(old)&&!qs.has(n)){
             val next=JSONObject()
             for(k in qs.keys())next.put(if(k==old)n else k,qs.get(k))
             val active=name==old
             db.put("queues",next)
             if(active)db.put("active",n)
           }
         }
         "queue"->{
           if(!qs.has(n)&&qs.length()>=20)return """{"limit":true}"""
           if(c.has("ids")){
             val old=qs.optJSONObject(n)
             val filtered=c.optBoolean("favoritesOnly",old?.optBoolean("favoritesOnly")?:false)
             val q=JSONObject().put("ids",c.getJSONArray("ids")).put("index",c.optInt("index"))
               .put("pos",if(n==name&&c.optBoolean("background"))pos else c.optInt("pos"))
               .put("favoritesOnly",filtered)
             qs.put(n,q)
             if(reconcile(q)&&n==name&&c.optBoolean("background"))load()
           }
           if(!c.optBoolean("background")){
             db.put("active",n)
             pos=queue!!.optInt("pos")
             playing=c.optBoolean("play",true)&&id.isNotEmpty()
             load()
           }
         }
       }
       version++;save();card.update()
     }
   }
   return JSONObject().put("libraryRevision",snapshot.revision).put("id",id).put("index",index).put("active",name).put("playing",playing).put("pos",pos).put("mac",mac).put("serial",serial).put("version",version).put("error",error).put("gains",gainFill.status()).put("writes",Replacement.status(this)).put("volume",audio.getStreamVolume(3)).put("max",audio.getStreamMaxVolume(3)).toString()
 }
 fun isFavorite():Boolean{
   val list=db.getJSONObject("lists").optJSONArray("Favorites")?:return false
   return (0 until list.length()).any{list.optString(it)==id}
 }
 private fun toggleFromTile(){
   if(playing || files.containsKey(id)){
     toggle(!playing)
     return
   }
   // Keep existing queues intact, including queues with no matching favorites.
   val tracks=JSONArray(snapshot.tracks)
   if(tracks.length()==0){
     android.widget.Toast.makeText(this,"No music found. Open MyMusic to check audio access.",android.widget.Toast.LENGTH_LONG).show()
     return
   }
   val queues=db.getJSONObject("queues")
   if(queues.length()>=20){
     android.widget.Toast.makeText(this,"Choose a queue in MyMusic first.",android.widget.Toast.LENGTH_SHORT).show()
     return
   }
   var title="All songs"
   var suffix=2
   while(queues.has(title))title="All songs ${suffix++}"
   val songs=JSONArray()
   for(i in 0 until tracks.length())songs.put(tracks.getJSONObject(i).getString("id"))
   command(JSONObject().put("op","queue").put("name",title).put("ids",songs))
 }
 override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
   // MainActivity starts the service on every resume. The first API request
   // already loads the library after Android grants audio access.
   if(intent?.action==null && libraryReady && settings.optBoolean("scanOnOpen",true))scheduleScan()
   val op=intent?.action?:return START_NOT_STICKY
   if(op==MusicTile.ACTION){
     if(libraryReady)toggleFromTile()
     else scanner.execute {
       val loaded=runCatching { initLibrary() }.isSuccess
       main.post {
         if(!scanner.isShutdown){
           if(loaded)toggleFromTile()
           else {
             android.widget.Toast.makeText(this,"Open MyMusic to grant music access.",android.widget.Toast.LENGTH_LONG).show()
             stopSelf(startId)
           }
         }
       }
     }
     return START_NOT_STICKY
   }
   if(!::db.isInitialized)return START_NOT_STICKY
   when(op){
     "close"->{toggle(false);stopForeground(STOP_FOREGROUND_REMOVE);stopSelf()}
     "dismissed"->if(playing)card.restore()
     "heart"->if(id.isNotBlank()){
       val lists=db.getJSONObject("lists")
       val favorites=lists.optJSONArray("Favorites")?:JSONArray().also{lists.put("Favorites",it)}
       val i=(0 until favorites.length()).firstOrNull{favorites.optString(it)==id}
       if(i==null)favorites.put(id) else favorites.remove(i)
       reconcileQueues()
       version++;save();card.update()
     }
     "rewind","forward"->if(id.isNotEmpty()){
       capture()
       val duration=if(prepared)mp!!.duration else info[id]?.optInt("duration")?:0
       val limit=if(duration>0)duration-1 else Int.MAX_VALUE
       val target=(pos.toLong()+if(op=="forward")10000 else -10000).coerceIn(0L,limit.toLong())
       command(JSONObject().put("op","seek").put("pos",target))
       report()
     }
     "prev","play","next"->command(JSONObject().put("op",op))
   }
   return START_NOT_STICKY
 }
 override fun onBind(i:Intent?)=null
 val noisy=object:BroadcastReceiver(){override fun onReceive(c:Context,i:Intent){preview.stop();if((playing||interrupted)&&!mac)toggle(false)}}
 override fun onCreate(){
   super.onCreate()
   getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("music","MyMusic",2))
   session=MediaSession(this,"MyMusic")
   session.setCallback(object:MediaSession.Callback(){
     override fun onPlay(){if(::db.isInitialized)toggle(true)}
     override fun onPause(){if(::db.isInitialized)toggle(false)}
     override fun onSkipToNext(){step(1)}
     override fun onSkipToPrevious(){step(-1)}
     override fun onSeekTo(p:Long){command(JSONObject().put("op","seek").put("pos",p))}
   })
   session.isActive=true
   registerReceiver(noisy,IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
   startForeground(34,card.build("MyMusic","Choose a song","",false,false))
   main.post(monitor)
   contentResolver.registerContentObserver(library,true,observer)
   server=Server();server.start(20000,false)
 }
 override fun onDestroy(){
   MusicTile.update(false)
   libraryReady=false
   contentResolver.unregisterContentObserver(observer)
   main.removeCallbacks(refresh)
   scanner.shutdownNow()
   if(::db.isInitialized)gainFill.close()
   Replacement.cancel()
   preview.stop();card.close();main.removeCallbacks(monitor);server.stop();unregisterReceiver(noisy);session.release();release();booster?.release();booster=null;audio.abandonAudioFocus(focus);super.onDestroy()}
 @Synchronized fun initLibrary(){
   if(!libraryReady){
     // The first scan already leaves out the excluded folders.
     val state=readState()
     excluded=excludedFolders(state.optJSONObject("settings"))
     added=addedDates(state)
     scan();importData(state);importDates();if(rememberDates())save();libraryReady=true;main.post{report();gainFill.update()}
   }
 }
 private fun imageBounds(bytes:ByteArray)=android.graphics.BitmapFactory.Options().apply{inJustDecodeBounds=true}.also{
   android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size,it)
 }
 private fun savePoster(encoded:String){
   val bytes=android.util.Base64.decode(encoded,android.util.Base64.NO_WRAP)
   val bounds=imageBounds(bytes)
   require(bounds.outMimeType=="image/png" && bounds.outWidth==1080 && bounds.outHeight in 712..1560)
   savePicture(bytes,"MyMusic-Most-played-${System.currentTimeMillis()}.png","image/png")
 }
 // Album art is saved as the player shows it, so edited artwork too. MediaStore numbers repeated names.
 private fun saveArt(encoded:String,name:String){
   val bytes=android.util.Base64.decode(encoded,android.util.Base64.NO_WRAP)
   val type=requireNotNull(imageType(bytes))
   require(imageBounds(bytes).outWidth>0)
   val file=name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"),"_").trim().take(120).ifEmpty{"Album art"}
   savePicture(bytes,"$file.${if(type=="image/jpeg")"jpg" else type.substringAfter('/')}",type)
 }
 // Publish only complete pictures. Run on the HTTP worker, away from playback.
 private fun savePicture(bytes:ByteArray,name:String,type:String){
   val values=ContentValues().apply{
     put(MediaStore.MediaColumns.DISPLAY_NAME,name)
     put(MediaStore.MediaColumns.RELATIVE_PATH,"Pictures/MyMusic")
     put(MediaStore.MediaColumns.MIME_TYPE,type)
     put(MediaStore.MediaColumns.IS_PENDING,1)
   }
   val uri=contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values)!!
   try{
     contentResolver.openOutputStream(uri)!!.use{it.write(bytes)}
     values.clear()
     values.put(MediaStore.MediaColumns.IS_PENDING,0)
     check(contentResolver.update(uri,values,null,null)==1)
   }catch(e:Exception){
     contentResolver.delete(uri,null,null)
     throw e
   }
 }
 val localKey by lazy{assets.open("localKey.key").bufferedReader().readText()}
 val pairedMac by lazy{assets.open("pairedMac.key").bufferedReader().readText().trim()}
 val remoteKey by lazy{assets.open("remoteKey.key").bufferedReader().readText()}
 inner class Server:NanoHTTPD(18745){
   override fun serve(s:IHTTPSession):Response{
     fun fail(st:Response.Status)=newFixedLengthResponse(st,"text/plain",st.description)
     val local=s.remoteIpAddress=="127.0.0.1"&&s.uri.startsWith("/$localKey/")
     if(!local&&(s.remoteIpAddress!=pairedMac||s.headers["x-music"]!="$remoteKey"||!s.uri.startsWith("/api/")))return fail(Response.Status.FORBIDDEN)
     val path=s.uri.substringAfter("/api/","")
     try{
       if(local&&!s.uri.contains("/api/")){
         val asset=s.uri.substringAfterLast('/').ifEmpty{"index.html"}
         return newFixedLengthResponse(Response.Status.OK,when(asset){"index.html"->"text/html";"player.css"->"text/css";else->"application/javascript"},assets.open(asset).bufferedReader().readText())
       }
       if(!libraryReady)initLibrary()
       val key=path.substringAfter("/")
       val fullCover=path.startsWith("cover/")
       if(fullCover||path.startsWith("art/")||path.startsWith("audio/")){
         val file=files[key]?:return fail(Response.Status.NOT_FOUND)
         if(fullCover||path.startsWith("art/")){
           // Clients add ?v= only for edited artwork, so cached unversioned URLs always hold the original.
           if(s.parameters.containsKey("v")){
             if(covers[key]=="none")return fail(Response.Status.NOT_FOUND)
             val custom=artwork(key)
             if(custom!=null)return newFixedLengthResponse(Response.Status.OK,imageType(custom),custom.inputStream(),custom.size.toLong()).apply{addHeader("Cache-Control","private, max-age=86400")}
           }
           if(fullCover){
             val picture=runCatching{
               val reader=MediaMetadataRetriever()
               try{reader.setDataSource(file.path);reader.embeddedPicture}finally{reader.release()}
             }.getOrNull()
             if(picture!=null){
               val type=imageType(picture)
               if(type!=null)return newFixedLengthResponse(Response.Status.OK,type,picture.inputStream(),picture.size.toLong()).apply{addHeader("Cache-Control","private, max-age=86400")}
             }
           }
           val data=runCatching{
             val bitmap=contentResolver.loadThumbnail(ContentUris.withAppendedId(library,key.toLong()),android.util.Size(600,600),null)
             ByteArrayOutputStream().apply{bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,90,this)}.toByteArray()
           }.getOrNull()?:return fail(Response.Status.NOT_FOUND)
           return newFixedLengthResponse(Response.Status.OK,"image/jpeg",data.inputStream(),data.size.toLong()).apply{addHeader("Cache-Control","private, max-age=86400")}
         }
         val total=file.length()
         val range=s.headers["range"]?.substringAfter("bytes=")
         val start=range?.substringBefore("-")?.toLongOrNull()?:0L
         val last=minOf(range?.substringAfter("-")?.toLongOrNull()?:total-1,total-1)
         if(start !in 0..last)return fail(Response.Status.RANGE_NOT_SATISFIABLE)
         val stream=file.inputStream()
         stream.channel.position(start)
         return newFixedLengthResponse(if(range==null)Response.Status.OK else Response.Status.PARTIAL_CONTENT,contentResolver.getType(ContentUris.withAppendedId(library,key.toLong()))?:"audio/mpeg",stream,last-start+1).apply{
           addHeader("Accept-Ranges","bytes")
           if(range!=null)addHeader("Content-Range","bytes $start-$last/$total")
         }
       }
       // Recent photos for the album art picker stay on the phone: the paired Mac cannot read them.
       if(path=="photos"||path.startsWith("photo/")){
         if(!local)return fail(Response.Status.FORBIDDEN)
         val images=MediaStore.Images.Media.EXTERNAL_CONTENT_URI
         if(path=="photos"){
           val ids=JSONArray()
           runCatching{
             contentResolver.query(images,arrayOf("_id"),null,null,"date_added DESC, _id DESC")?.use{c->
               while(ids.length()<4&&c.moveToNext())ids.put(c.getString(0))
             }
           }
           return newFixedLengthResponse(Response.Status.OK,"application/json",ids.toString()).apply{addHeader("Cache-Control","no-store")}
         }
         val uri=ContentUris.withAppendedId(images,key.toLongOrNull()?:return fail(Response.Status.NOT_FOUND))
         val full=s.parameters.containsKey("full")
         val data=runCatching{
           val bitmap=if(full)android.graphics.ImageDecoder.decodeBitmap(android.graphics.ImageDecoder.createSource(contentResolver,uri)){decoder,info,_->
             // Camera photos can be 100 MP. Decode at album art size so the WebView never holds the original.
             val scale=minOf(1f,1200f/maxOf(info.size.width,info.size.height))
             decoder.setTargetSize(maxOf(1,(info.size.width*scale).toInt()),maxOf(1,(info.size.height*scale).toInt()))
             decoder.allocator=android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE
           }else contentResolver.loadThumbnail(uri,android.util.Size(192,192),null)
           ByteArrayOutputStream().apply{bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,if(full)92 else 85,this)}.toByteArray()
         }.getOrNull()?:return fail(Response.Status.NOT_FOUND)
         return newFixedLengthResponse(Response.Status.OK,"image/jpeg",data.inputStream(),data.size.toLong()).apply{addHeader("Cache-Control","no-store")}
       }
       if(path.startsWith("info/")){
         val file=files[key]?:return fail(Response.Status.NOT_FOUND)
         return newFixedLengthResponse(Response.Status.OK,"application/json; charset=utf-8",songDetails(file).toString()).apply{addHeader("Cache-Control","no-store")}
       }
       if(path.startsWith("gain/")){
         if(s.method!=Method.POST)return fail(Response.Status.FORBIDDEN)
         val body=HashMap<String,String>()
         s.parseBody(body)
         val cmd=JSONObject(body["postData"]?:"{}")
         val album=cmd.optJSONArray("album")?.let{a->(0 until a.length()).map{a.getString(it)}}
         val json=runCatching{ReplayGain.calculate(this@Music,key,album,cmd.optBoolean("reload"),cmd.optBoolean("tags"),cmd.optBoolean("allTracks"))}.getOrElse{
           android.util.Log.w("MyMusic","ReplayGain failed",it)
           JSONObject().put("error",if(it is IllegalStateException)it.message else "Could not calculate ReplayGain.")
         }
         return newFixedLengthResponse(Response.Status.OK,"application/json",json.toString())
       }
       // Write every tag edit still kept in MyMusic, or stop doing so. Progress is in the state.
       if(path=="write-all"||path=="write-stop"){
         if(s.method!=Method.POST)return fail(Response.Status.FORBIDDEN)
         s.parseBody(HashMap())
         val result=runCatching { if(path=="write-all")Replacement.writeAll(this@Music) else Replacement.stopWriting() }
         val json=JSONObject().put("started",result.isSuccess)
         result.exceptionOrNull()?.let{json.put("error",if(it is IllegalStateException)it.message else "Could not write the song files.")}
         return newFixedLengthResponse(Response.Status.OK,"application/json",json.toString())
       }
       if(path.startsWith("write/")){
         if(s.method!=Method.POST)return fail(Response.Status.FORBIDDEN)
         s.parseBody(HashMap())
         val result=runCatching { Replacement.writeTags(this@Music,key) }
         val json=JSONObject().put("saved",result.isSuccess).put("written",result.getOrDefault(false))
         result.exceptionOrNull()?.let{
           android.util.Log.w("MyMusic","Tag write failed",it)
           json.put("error",if(it is IllegalStateException)it.message else "Could not write the song file.")
         }
         return newFixedLengthResponse(Response.Status.OK,"application/json",json.toString())
       }
       if(path.startsWith("delete/")){
         if(s.method!=Method.POST)return fail(Response.Status.FORBIDDEN)
         s.parseBody(HashMap())
         val result=runCatching { Replacement.delete(this@Music,key) }
         val json=JSONObject().put("deleted",result.isSuccess)
         result.exceptionOrNull()?.let{
           android.util.Log.w("MyMusic","Delete failed",it)
           json.put("error",if(it is IllegalStateException)it.message else "Could not delete the song.")
         }
         return newFixedLengthResponse(Response.Status.OK,"application/json",json.toString())
       }
       if(path.startsWith("replace/")){
         if(s.method!=Method.POST)return fail(Response.Status.FORBIDDEN)
         val result=runCatching { Replacement.save(this@Music,key,s.headers,s.inputStream,local) }
         val json=JSONObject().put("saved",result.isSuccess)
         result.exceptionOrNull()?.let{json.put("error",if(it is IllegalStateException)it.message else "Could not replace the song. Check Android write access and free space.")}
         return newFixedLengthResponse(Response.Status.OK,"application/json",json.toString())
       }
       val body=HashMap<String,String>()
       if(s.method==Method.POST)s.parseBody(body)
       val result=when(path){
         "poster"->{
           if(!local || s.method!=Method.POST)return fail(Response.Status.FORBIDDEN)
           savePoster(JSONObject(body.getValue("postData")).getString("png"))
           """{"saved":true}"""
         }
         "save-art"->{
           if(!local || s.method!=Method.POST)return fail(Response.Status.FORBIDDEN)
           val cmd=JSONObject(body.getValue("postData"))
           saveArt(cmd.getString("image"),cmd.getString("name"))
           """{"saved":true}"""
         }
         "preview"->{
           require(s.method==Method.POST)
           val cmd=JSONObject(body.getValue("postData"))
           val pcm=if(cmd.has("pcm"))android.util.Base64.decode(cmd.getString("pcm"),android.util.Base64.NO_WRAP) else null
           val task=FutureTask<String>{preview.request(cmd,pcm)}
           main.post(task);task.get()
         }
         "gainFailures"->{
           val task=FutureTask<String>{gainFill.failures().toString()}
           main.post(task);task.get()
         }
         "writeFailures"->{
           val task=FutureTask<String>{Replacement.failures(this@Music).toString()}
           main.post(task);task.get()
         }
         "tracks"->snapshot.tracks
         "scan"->{scan();snapshot.tracks}
         else->{
           val cmd=JSONObject(body["postData"]?:"{}")
           if(!local && cmd.optString("op") in listOf("shortcut","share","move","rename"))return fail(Response.Status.FORBIDDEN)
           val task=FutureTask<String>{if(path=="db")db.toString() else command(cmd)}
           main.post(task);task.get()
         }
       }
       return newFixedLengthResponse(Response.Status.OK,"application/json; charset=utf-8",result).apply{addHeader("Cache-Control","no-store")}
     }catch(e:Exception){android.util.Log.e("MyMusic","Request failed",e);return fail(Response.Status.INTERNAL_ERROR)}
   }
 }
}
// Excluding a folder excludes its subfolders. Mirrors folderOf and isExcluded in web/src/folders.ts:
// songs at the top of shared storage are in "Storage".
fun isExcluded(path:String,excluded:List<String>):Boolean{
  if(excluded.isEmpty())return false
  val folder=path.substringBeforeLast('/',"").ifEmpty{"Storage"}
  return excluded.any{folder==it||folder.startsWith("$it/")}
}
fun imageType(data:ByteArray)=if(data.size<=4)null else when(data[0].toInt() and 255){137->"image/png";255->"image/jpeg";82->"image/webp";else->null}
