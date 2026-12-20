package com.kalenwallin.mymusic

import android.app.Activity
import android.content.*
import android.os.Bundle
import android.provider.MediaStore
import android.widget.Toast

/** Only a local user gesture can start this private activity. Android manages write consent. */
class FileAction:Activity(){
    private val uri by lazy{ ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,intent.getLongExtra("id",-1)) }
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        if(savedInstanceState!=null)return
        if(intent.getStringExtra("op")=="share"){
            startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply{
                type=contentResolver.getType(uri)?:"audio/*"
                putExtra(Intent.EXTRA_STREAM,uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            },"Share audio"))
            finish()
            return
        }
        runCatching{
            val grant=MediaStore.createWriteRequest(contentResolver,listOf(uri))
            startIntentSenderForResult(grant.intentSender,8,null,0,0,0)
        }.onFailure{done("Cannot request permission for this song")}
    }
    override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?){
        super.onActivityResult(requestCode,resultCode,data)
        if(requestCode!=8||resultCode!=RESULT_OK){finish();return}
        runCatching{
            val value=intent.getStringExtra("value")!!.trim()
            require(value.isNotEmpty()&&!value.contains('/')&&!value.contains('\\')&&!value.startsWith("."))
            val edit=ContentValues()
            if(intent.getStringExtra("op")=="move")edit.put("relative_path","Music/$value/")
            else edit.put("_display_name",value+"."+intent.getStringExtra("extension"))
            check(contentResolver.update(uri,edit,null,null)==1)
        }.onSuccess{done("Saved. Use Scan for music to refresh paths.")}.onFailure{done("File unchanged")}
    }
    private fun done(message:String){Toast.makeText(this,message,Toast.LENGTH_LONG).show();finish()}
}
