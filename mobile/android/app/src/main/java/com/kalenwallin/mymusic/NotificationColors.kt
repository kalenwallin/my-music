package com.kalenwallin.mymusic

import android.graphics.Bitmap
import android.graphics.Color
import androidx.core.graphics.ColorUtils
import androidx.palette.graphics.Palette

/**
 * Notification colours from the album art, matching Musicolet's notification. The background is picked the
 * way Android's media notifications pick it: the main colour of the left half of the art, skipping black or
 * white when another colour is common enough. Text and buttons use the art's light vibrant colour (dark
 * vibrant on light backgrounds), however few pixels have it, made lighter or darker until readable.
 */
data class Scheme(val background:Int, val primary:Int, val secondary:Int){
    /**
     * Whether logo bars of this colour would vanish into the logo's tile. Samsung picks the tile: the
     * background colour, in dark mode made light enough to stand out on black, then always dark enough for
     * 4.5:1 against near white. So in dark mode every tile is about equally bright. The background and
     * primary colours contrast, so at least one of them always shows.
     */
    fun vanishes(color:Int,night:Boolean):Boolean{
        val brightest=(ColorUtils.calculateLuminance(nearWhite)+.05)/4.5-.05
        val tile=if(night)brightest else minOf(brightest,ColorUtils.calculateLuminance(background))
        val bars=ColorUtils.calculateLuminance(color)
        return (maxOf(tile,bars)+.05)/(minOf(tile,bars)+.05)<2
    }
    /**
     * The same hues with the background at the brightness Samsung gives the logo's tile, so that the tile
     * disappears into it. Text and buttons are made readable on it again, which leaves most of them near white.
     */
    fun blended(night:Boolean):Scheme{
        var back=background
        if(night&&ColorUtils.calculateContrast(back,Color.BLACK)<4.5)back=lighten(back,Color.BLACK)
        if(ColorUtils.calculateContrast(back,nearWhite)<4.5)back=darken(back,nearWhite)
        return Scheme(back,readable(primary,back),ColorUtils.compositeColors(0xa6ffffff.toInt(),back))
    }
    companion object {
        private val nearWhite=0xfffafafa.toInt()
        val default=Scheme(0xff101719.toInt(),Color.WHITE,faint(0xff101719.toInt(),Color.WHITE))
        private const val area=150*150

        fun from(art:Bitmap):Scheme{
            val background=background(Palette.from(art).setRegion(0,0,art.width/2,art.height).clearFilters().resizeBitmapArea(area).generate())
            val colours=Palette.from(art).clearFilters().addFilter{_,hsl->!blackOrWhite(hsl)}.resizeBitmapArea(area).generate()
            val primary=readable(foreground(background,colours),background)
            return Scheme(background,primary,faint(background,primary))
        }

        // Secondary text is a faint white under a primary colour lighter than the background, or a faint black
        // under a darker one.
        private fun faint(background:Int,primary:Int)=ColorUtils.compositeColors(
            if(ColorUtils.calculateLuminance(primary)<ColorUtils.calculateLuminance(background))0x8c000000.toInt() else 0x59ffffff,background)
        private fun light(color:Int)=ColorUtils.calculateLuminance(color)>.5
        private fun blackOrWhite(hsl:FloatArray)=hsl[2]<=.08f||hsl[2]>=.9f

        private fun background(palette:Palette):Int{
            val dominant=palette.dominantSwatch?:return Color.WHITE
            if(!blackOrWhite(dominant.hsl))return dominant.rgb
            val second=palette.swatches.filter{it!==dominant&&!blackOrWhite(it.hsl)}.maxByOrNull{it.population}
            // Keep the black or white only when it covers far more of the art than any colour.
            if(second==null||dominant.population/second.population.toFloat()>2.5f)return dominant.rgb
            return second.rgb
        }

        private fun foreground(background:Int,p:Palette)=
            if(light(background))(p.darkVibrantSwatch?:p.darkMutedSwatch?:p.vibrantSwatch?:p.mutedSwatch?:p.dominantSwatch)?.rgb?:Color.BLACK
            else (p.lightVibrantSwatch?:p.lightMutedSwatch?:p.vibrantSwatch?:p.mutedSwatch?:p.dominantSwatch)?.rgb?:Color.WHITE

        // Android's text contrast rule for coloured notifications: at least 4.5:1 against the background.
        private fun readable(color:Int,background:Int):Int{
            if(ColorUtils.calculateContrast(color,background)>=4.5)return color
            val back=ColorUtils.calculateLuminance(background)
            val text=ColorUtils.calculateLuminance(color)
            val lightBackground=back>text&&ColorUtils.calculateContrast(Color.BLACK,background)>=4.5||
                back<=text&&ColorUtils.calculateContrast(Color.WHITE,background)<4.5
            return if(lightBackground)lightness(darken(color,background),-20) else lightness(lighten(color,background),10)
        }

        private fun darken(color:Int,background:Int):Int{
            val lab=DoubleArray(3)
            ColorUtils.colorToLAB(color,lab)
            var low=0.0
            var high=lab[0]
            for(i in 0 until 15){
                if(high-low<=.00001)break
                val l=(low+high)/2
                if(ColorUtils.calculateContrast(ColorUtils.LABToColor(l,lab[1],lab[2]),background)>4.5)low=l else high=l
            }
            return ColorUtils.LABToColor(low,lab[1],lab[2])
        }

        private fun lighten(color:Int,background:Int):Int{
            val hsl=FloatArray(3)
            ColorUtils.colorToHSL(color,hsl)
            var low=hsl[2]
            var high=1f
            var result=color
            for(i in 0 until 15){
                if(high-low<=.00001f)break
                hsl[2]=(low+high)/2
                result=ColorUtils.HSLToColor(hsl)
                if(ColorUtils.calculateContrast(result,background)>4.5)high=hsl[2] else low=hsl[2]
            }
            return result
        }

        private fun lightness(color:Int,amount:Int):Int{
            val lab=DoubleArray(3)
            ColorUtils.colorToLAB(color,lab)
            return ColorUtils.LABToColor((lab[0]+amount).coerceIn(0.0,100.0),lab[1],lab[2])
        }
    }
}
