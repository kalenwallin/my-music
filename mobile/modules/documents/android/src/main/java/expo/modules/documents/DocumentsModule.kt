package expo.modules.documents

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.util.Base64
import com.kyant.taglib.Picture
import com.kyant.taglib.TagLib
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.concurrent.Executors

class DocumentsModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)
  private val resolver get() = context.contentResolver
  private val input get() = File(context.cacheDir, "original.audio")
  private val worker = Executors.newSingleThreadExecutor()
  private var source: Uri? = null
  private var pending: Promise? = null
  private var rendered: File? = null

  private fun pick(intent: Intent, code: Int, promise: Promise) {
    check(pending == null)
    val activity = requireNotNull(appContext.currentActivity)
    pending = promise
    try {
      activity.startActivityForResult(intent.addCategory(Intent.CATEGORY_OPENABLE), code)
    } catch (e: Exception) { pending = null; throw e }
  }

  private fun matches(uri: Uri, file: File): Boolean {
    fun digest(stream: java.io.InputStream) = stream.use {
      val hash = MessageDigest.getInstance("SHA-256")
      val buffer = ByteArray(65536)
      while (true) {
        val n = it.read(buffer)
        if (n < 0) break
        hash.update(buffer, 0, n)
      }
      hash.digest()
    }
    return digest(requireNotNull(resolver.openInputStream(uri))).contentEquals(digest(file.inputStream()))
  }

  private fun write(uri: Uri, file: File) {
    require(file.length() > 0)
    requireNotNull(resolver.openOutputStream(uri, "wt")).use { out ->
      file.inputStream().use { it.copyTo(out) }
    }
    check(matches(uri, file)) { "Write verification failed" }
  }

  /** Copy every tag and picture from the original into the edited file and verify the result. */
  private fun restoreMetadata(original: File, edited: File, replayGain: String) {
    fun fd(file: File, mode: Int = ParcelFileDescriptor.MODE_READ_ONLY) = ParcelFileDescriptor.open(file, mode).detachFd()
    val tags = TagLib.getMetadata(fd(original), false)?.propertyMap ?: return // FFmpeg's copy is all we have.
    val pictures = TagLib.getPictures(fd(original)) ?: emptyArray<Picture>()
    val gain = Regex("""(-?\d{1,2}\.\d{2} dB)\|(\d\.\d{6})""").matchEntire(replayGain)?.let { it.groupValues[1] to it.groupValues[2] }
    if (gain != null && tags.keys.any { it.startsWith("REPLAYGAIN_") }) {
      // The cut changed the loudness, so refresh the track values. Album values stay.
      tags["REPLAYGAIN_TRACK_GAIN"] = arrayOf(gain.first)
      tags["REPLAYGAIN_TRACK_PEAK"] = arrayOf(gain.second)
    }
    val failed = "Could not preserve the song's metadata. Original unchanged."
    fun tagsMatch() = TagLib.getMetadata(fd(edited), false)?.propertyMap?.let { saved ->
      saved.keys == tags.keys && tags.all { (k, v) -> v.contentEquals(saved[k]) }
    } == true
    fun picturesMatch() = (TagLib.getPictures(fd(edited)) ?: emptyArray<Picture>()).let { saved ->
      saved.size == pictures.size && pictures.indices.all {
        val (o, n) = pictures[it] to saved[it]
        o.data.contentEquals(n.data) && o.mimeType == n.mimeType && o.pictureType == n.pictureType && o.description == n.description
      }
    }
    val rw = ParcelFileDescriptor.MODE_READ_WRITE
    if (!tagsMatch()) check(TagLib.savePropertyMap(fd(edited, rw), tags) && tagsMatch()) { failed }
    if (!picturesMatch()) check(TagLib.savePictures(fd(edited, rw), pictures) && picturesMatch()) { failed }
  }

  private fun copyIn(uri: Uri) {
    val tmp = File(context.cacheDir, "incoming")
    requireNotNull(resolver.openInputStream(uri)).use { stream ->
      tmp.outputStream().use { stream.copyTo(it) }
    }
    require(tmp.length() in 1..100000000L) { "Choose a song under 100 MB" }
    check(tmp.renameTo(input))
  }

  override fun definition() = ModuleDefinition {
    Name("CutterDocuments")
    AsyncFunction("library") { id: String ->
      val uri = android.content.ContentUris.withAppendedId(android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id.toLong())
      val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
      } ?: error("Song no longer available")
      copyIn(uri)
      source = uri
      mapOf("name" to name, "path" to input.path, "size" to input.length().toInt(),
        "libraryId" to id, "replace" to true)
    }
    AsyncFunction("open") { promise: Promise ->
      pick(Intent(Intent.ACTION_OPEN_DOCUMENT).setType("audio/*")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION), 7312, promise)
    }
    AsyncFunction("chunk") { offset: Int ->
      RandomAccessFile(input, "r").use {
        it.seek(offset.toLong())
        val bytes = ByteArray(minOf(196608L, it.length() - offset).toInt())
        it.readFully(bytes)
        Base64.encodeToString(bytes, Base64.NO_WRAP)
      }
    }
    AsyncFunction("save") { path: String, name: String, mime: String, replace: Boolean, replayGain: String, promise: Promise ->
      val file = File(path)
      if (replace) {
        val uri = requireNotNull(source)
        check(matches(uri, input)) { "Source changed. Reopen it before replacing." }
        restoreMetadata(input, file, replayGain)
        try {
          write(uri, file)
          promise.resolve(true)
        } catch (e: Exception) {
          if (!matches(uri, input)) write(uri, input)
          throw e
        }
      } else {
        rendered = file
        pick(Intent(Intent.ACTION_CREATE_DOCUMENT).setType(mime).putExtra(Intent.EXTRA_TITLE, name), 7313, promise)
      }
    }
    OnActivityResult { _, result ->
      if (result.requestCode in 7312..7313) {
        val promise = pending
        pending = null
        val uri = result.data?.data
        if (uri == null || result.resultCode != Activity.RESULT_OK) promise?.resolve(null)
        else worker.execute {
          try {
            if (result.requestCode == 7313) {
              check(uri != source)
              write(uri, requireNotNull(rendered))
              promise?.resolve(true)
            } else {
              val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
              } ?: "Track"
              copyIn(uri)
              source = uri
              promise?.resolve(mapOf("name" to name, "path" to input.path, "size" to input.length().toInt()))
            }
          } catch (e: Exception) { promise?.reject("DOCUMENT", e.message, e) }
        }
      }
    }
    OnDestroy { worker.shutdown() }
  }
}
