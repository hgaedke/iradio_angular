package com.hgaedke.irremote

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/*
 * WebSocket-Protokoll des Command-Servers (siehe doc/app-commands.component.ts).
 * Jede Nachricht ist ein JSON-Objekt mit genau einem Kommando-Schlüssel
 * (plus optionalen Parametern für dieses Kommando).
 */

enum class RemoteApp(val id: String, val label: String) {
    RADIO1("radio1", "Radio 1"),
    RADIO2("radio2", "Radio 2"),
    MUSIC("music", "Musik"),
    VIDEO("video", "Video");

    val isRadio: Boolean get() = this == RADIO1 || this == RADIO2

    companion object {
        fun fromId(id: String?): RemoteApp? = entries.find { it.id == id }
    }
}

data class MusicStatus(
    val viewMode: String,
    val albumName: String,
    val currentSongName: String,
    val folder: String,
    val directories: List<String>,
    val files: List<String>,
    val playing: Boolean,
    val currentTime: Double,
    val duration: Double,
    val volume: Double,
) {
    val isPlaybackView: Boolean get() = viewMode == "VIEW_MODE_PLAYBACK"
}

data class VideoStatus(
    val files: List<String>,
    val activeIndex: Int,
    val activeFile: String,
    val playing: Boolean,
    val currentTime: Double,
    val duration: Double,
    val volume: Double,
)

/** Antwort auf [Commands.STATUS_GET]. */
data class AppStatus(
    val app: RemoteApp?,
    /** Nummer des aktuellen Senders; nur bei aktiver Radio-App. */
    val radioStation: Int?,
    /** Namen aller Sender der aktiven Radio-App; Index = Sendernummer. */
    val radioStations: List<String>,
    val music: MusicStatus?,
    val video: VideoStatus?,
)

/** Baut die Kommando-Nachrichten, die an den Server geschickt werden. */
object Commands {
    const val STATUS_GET = """{"status":"get"}"""

    fun notification(text: String) = json("notification" to text)
    fun app(app: RemoteApp) = json("app" to app.id)
    fun radioStation(station: Int) = json("radio_station" to station)
    fun volume(level: Double) = json("volume" to level)

    fun musicOpenFolder(index: Int) = json("music" to "open_folder", "folder" to index)
    fun musicBack() = json("music" to "back")
    fun musicPlayFile(index: Int) = json("music" to "play_file", "file" to index)
    fun musicPlayNext() = json("music" to "play_next_file")
    fun musicPlayPrevious() = json("music" to "play_previous_file")
    fun musicScrollUp() = json("music" to "scroll_up")
    fun musicScrollDown() = json("music" to "scroll_down")
    fun musicPlay() = json("music" to "play")
    fun musicPause() = json("music" to "pause")
    fun musicStop() = json("music" to "stop")
    fun musicForward(seconds: Int = 10) = json("music" to "forward", "seconds" to seconds)
    fun musicRewind(seconds: Int = 10) = json("music" to "rewind", "seconds" to seconds)
    fun musicVolume(level: Double = 1.0) = json("music" to "volume", "level" to level)

    fun videoPlay(index: Int? = null) =
        if (index == null) json("video" to "play") else json("video" to "play", "file" to index)
    fun videoPause() = json("video" to "pause")
    fun videoStop() = json("video" to "stop")
    fun videoForward(seconds: Int = 10) = json("video" to "forward", "seconds" to seconds)
    fun videoRewind(seconds: Int = 10) = json("video" to "rewind", "seconds" to seconds)
    fun videoScrollUp() = json("video" to "scroll_up")
    fun videoScrollDown() = json("video" to "scroll_down")
    fun videoVolume(level: Double = 1.0) = json("video" to "volume", "level" to level)

    private fun json(vararg pairs: Pair<String, Any>): String =
        JSONObject().apply { pairs.forEach { (key, value) -> put(key, value) } }.toString()
}

/**
 * Wertet eine empfangene Nachricht als Status-Nachricht aus.
 * Liefert null, wenn es keine Status-Nachricht ist (oder sie nicht lesbar ist).
 */
fun parseStatus(text: String): AppStatus? = try {
    val json = JSONObject(text)
    val music = json.optJSONObject("music")
    val video = json.optJSONObject("video")
    // Status-Nachrichten enthalten "music"/"video" als Objekte, Kommandos als Strings.
    if (music == null && video == null) {
        null
    } else {
        AppStatus(
            app = RemoteApp.fromId(json.optString("app")),
            radioStation = if (json.has("radio_station")) json.optInt("radio_station") else null,
            // Die Farbe ("color") der Sender wird bewusst nicht übernommen.
            radioStations = json.optJSONArray("radio_stations").let { stations ->
                if (stations == null) emptyList()
                else List(stations.length()) { stations.optJSONObject(it)?.optString("name").orEmpty() }
            },
            music = music?.let {
                MusicStatus(
                    viewMode = it.optString("view_mode"),
                    albumName = it.optString("album_name"),
                    currentSongName = it.optString("current_song_name"),
                    folder = it.optString("folder"),
                    directories = it.optJSONArray("directories").toStringList(),
                    files = it.optJSONArray("files").toStringList(),
                    playing = it.optBoolean("playing"),
                    currentTime = it.optDouble("current_time", 0.0),
                    duration = it.optDouble("duration", 0.0),
                    volume = it.optDouble("volume", 1.0),
                )
            },
            video = video?.let {
                VideoStatus(
                    files = it.optJSONArray("files").toStringList(),
                    activeIndex = it.optInt("active_index", -1),
                    activeFile = it.optString("active_file"),
                    playing = it.optBoolean("playing"),
                    currentTime = it.optDouble("current_time", 0.0),
                    duration = it.optDouble("duration", 0.0),
                    volume = it.optDouble("volume", 1.0),
                )
            },
        )
    }
} catch (e: JSONException) {
    null
}

private fun JSONArray?.toStringList(): List<String> =
    if (this == null) emptyList() else List(length()) { optString(it) }
