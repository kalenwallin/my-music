package com.kalenwallin.mymusic

// Keep stored positions in the full queue, even when playback skips hidden songs.
class PlaybackOrder(size:Int, current:Int, eligible:(Int)->Boolean) {
    private val slots=(0 until size).filter(eligible)
    private val match=slots.binarySearch(current)
    val position=when {
        match>=0 -> match
        -match-1<slots.size -> -match-1
        else -> 0
    }
    fun at(offset:Int=0, wrap:Boolean=false):Int {
        if(slots.isEmpty())return -1
        val target=position+offset
        return slots.getOrNull(if(wrap)Math.floorMod(target,slots.size) else target)?:-1
    }
}
