package com.hgaedke.irremote

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.hgaedke.irremote.ui.theme.IRRemoteTheme

/** Fernbedienung für den verbundenen Server. [onSend] erwartet eine Nachricht aus [Commands]. */
@Composable
fun RemoteScreen(
    server: Server,
    status: String,
    connected: Boolean,
    appStatus: AppStatus?,
    onSend: (String) -> Unit,
    onReconnectClick: () -> Unit,
    onChangeServerClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(16.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f)) {
                Text(text = server.name, style = MaterialTheme.typography.titleLarge)
                Text(text = status, style = MaterialTheme.typography.bodySmall)
            }
            TextButton(onClick = onChangeServerClick) { Text("Server wechseln") }
        }
        if (!connected) {
            Button(onClick = onReconnectClick, modifier = Modifier.fillMaxWidth()) {
                Text("Neu verbinden")
            }
        }

        Spacer(modifier = Modifier.height(12.dp))
        AppSelector(
            activeApp = appStatus?.app,
            enabled = connected,
            onSelect = { onSend(Commands.app(it)) }
        )
        Spacer(modifier = Modifier.height(12.dp))

        Box(modifier = Modifier
            .weight(1f)
            .fillMaxWidth()) {
            val app = appStatus?.app
            when {
                appStatus == null || app == null -> CenterText(
                    if (connected) "Warte auf Status …" else "Nicht verbunden"
                )
                app.isRadio -> RadioPanel(appStatus, connected, onSend)
                app == RemoteApp.MUSIC -> appStatus.music
                    ?.let { MusicPanel(it, connected, onSend) }
                    ?: CenterText("Kein Musik-Status")
                else -> appStatus.video
                    ?.let { VideoPanel(it, connected, onSend) }
                    ?: CenterText("Kein Video-Status")
            }
        }

        Spacer(modifier = Modifier.height(12.dp))
        NotificationInput(enabled = connected, onSend = { onSend(Commands.notification(it)) })
    }
}

@Composable
private fun AppSelector(activeApp: RemoteApp?, enabled: Boolean, onSelect: (RemoteApp) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        RemoteApp.entries.forEach { app ->
            ToggleButton(
                text = app.label,
                selected = app == activeApp,
                enabled = enabled,
                onClick = { onSelect(app) }
            )
        }
    }
}

@Composable
private fun RadioPanel(appStatus: AppStatus, enabled: Boolean, onSend: (String) -> Unit) {
    Column {
        val station = appStatus.radioStation
        val stations = appStatus.radioStations
        Text(
            text = stations.getOrNull(station ?: -1)?.let { "Aktueller Sender: $it" } ?: "Sender unbekannt",
            style = MaterialTheme.typography.titleMedium
        )
        Spacer(modifier = Modifier.height(12.dp))
        if (stations.isEmpty()) {
            CenterText("Keine Sender")
        }
        // Zwei Sender pro Zeile, damit auch längere Sendernamen Platz haben
        stations.indices.chunked(2).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                row.forEach { index ->
                    ToggleButton(
                        text = stations[index].ifEmpty { "Sender ${index + 1}" },
                        selected = index == station,
                        enabled = enabled,
                        maxLines = 2,
                        onClick = { onSend(Commands.radioStation(index)) }
                    )
                }
                // Leerer Platzhalter, damit ein einzelner Sender in der letzten Zeile nicht die volle Breite bekommt
                if (row.size == 1) Spacer(modifier = Modifier.weight(1f))
            }
            Spacer(modifier = Modifier.height(8.dp))
        }
        Spacer(modifier = Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
          ControlButton("Loud", true) { onSend(Commands.volume(1.0)) }
          ControlButton("Middle", true) { onSend(Commands.volume(0.5)) }
          ControlButton("Quiet", true) { onSend(Commands.volume(0.0)) }
        }
    }
}

@Composable
private fun MusicPanel(music: MusicStatus, enabled: Boolean, onSend: (String) -> Unit) {
    Column {
        Text(
            text = music.albumName.ifEmpty { "Musik" },
            style = MaterialTheme.typography.titleMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        if (music.currentSongName.isNotEmpty()) {
            Text(
                text = "♪ ${music.currentSongName}",
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = playbackLine(music.playing, music.currentTime, music.duration),
                style = MaterialTheme.typography.bodyMedium
            )
        }
        Spacer(modifier = Modifier.height(8.dp))
        // Wiedergabe-Steuerung wirkt laut Schnittstelle nur in der Wiedergabe-Ansicht
        val playbackEnabled = enabled && music.isPlaybackView
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            ControlButton("−10s", playbackEnabled) { onSend(Commands.musicRewind()) }
            ControlButton("▶", playbackEnabled) { onSend(Commands.musicPlay()) }
            ControlButton("⏸", playbackEnabled) { onSend(Commands.musicPause()) }
            ControlButton("⏹", playbackEnabled) { onSend(Commands.musicStop()) }
            ControlButton("+10s", playbackEnabled) { onSend(Commands.musicForward()) }
        }
        Spacer(modifier = Modifier.height(4.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            ControlButton("Zurück", enabled) { onSend(Commands.musicBack()) }
            ControlButton("⏮", playbackEnabled) { onSend(Commands.musicPlayPrevious()) }
            ControlButton("⏭", playbackEnabled) { onSend(Commands.musicPlayNext()) }
            ControlButton("▲", enabled) { onSend(Commands.musicScrollUp()) }
            ControlButton("▼", enabled) { onSend(Commands.musicScrollDown()) }
        }
        Spacer(modifier = Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            ControlButton("Loud", playbackEnabled) { onSend(Commands.musicVolume(1.0)) }
            ControlButton("Middle", playbackEnabled) { onSend(Commands.musicVolume(0.5)) }
            ControlButton("Quiet", playbackEnabled) { onSend(Commands.musicVolume(0.0)) }
        }
        Spacer(modifier = Modifier.height(8.dp))
        if (music.isPlaybackView) {
            // Wiedergabe-Ansicht: Dateien des Albums, Antippen spielt die Datei
            SelectableList(
                items = music.files,
                selectedIndex = music.files.indexOf(music.currentSongName),
                emptyText = "Keine Dateien",
                enabled = enabled,
                label = { it },
                onClick = { onSend(Commands.musicPlayFile(it)) }
            )
        } else {
            // Ordner-Ansicht: Unterordner, Antippen öffnet den Ordner
            SelectableList(
                items = music.directories,
                selectedIndex = -1,
                emptyText = "Keine Unterordner",
                enabled = enabled,
                label = { "📁 $it" },
                onClick = { onSend(Commands.musicOpenFolder(it)) }
            )
        }
    }
}

@Composable
private fun VideoPanel(video: VideoStatus, enabled: Boolean, onSend: (String) -> Unit) {
    Column {
        Text(
            text = video.activeFile.ifEmpty { "Kein Video" },
            style = MaterialTheme.typography.titleMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        if (video.activeIndex >= 0) {
            Text(
                text = playbackLine(video.playing, video.currentTime, video.duration),
                style = MaterialTheme.typography.bodyMedium
            )
        }
        Spacer(modifier = Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            ControlButton("−10s", enabled) { onSend(Commands.videoRewind()) }
            ControlButton("▶", enabled) { onSend(Commands.videoPlay()) }
            ControlButton("⏸", enabled) { onSend(Commands.videoPause()) }
            ControlButton("⏹", enabled) { onSend(Commands.videoStop()) }
            ControlButton("+10s", enabled) { onSend(Commands.videoForward()) }
        }
        Spacer(modifier = Modifier.height(4.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            ControlButton("▲ Liste", enabled) { onSend(Commands.videoScrollUp()) }
            ControlButton("▼ Liste", enabled) { onSend(Commands.videoScrollDown()) }
        }
        Spacer(modifier = Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
          ControlButton("Loud", enabled) { onSend(Commands.videoVolume(1.0)) }
          ControlButton("Middle", enabled) { onSend(Commands.videoVolume(0.5)) }
          ControlButton("Quiet", enabled) { onSend(Commands.videoVolume(0.0)) }
        }
      Spacer(modifier = Modifier.height(8.dp))
        // Antippen startet das Video und macht es zum aktiven Video
        SelectableList(
            items = video.files,
            selectedIndex = video.activeIndex,
            emptyText = "Keine Videos",
            enabled = enabled,
            label = { it },
            onClick = { onSend(Commands.videoPlay(it)) }
        )
    }
}

@Composable
private fun NotificationInput(enabled: Boolean, onSend: (String) -> Unit) {
    var text by rememberSaveable { mutableStateOf("Hello") }
    Row(verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(
            value = text,
            onValueChange = { text = it },
            label = { Text("Benachrichtigung") },
            singleLine = true,
            modifier = Modifier.weight(1f)
        )
        Spacer(modifier = Modifier.width(8.dp))
        Button(onClick = { onSend(text) }, enabled = enabled && text.isNotBlank()) {
            Text("Senden")
        }
    }
}

@Composable
private fun SelectableList(
    items: List<String>,
    selectedIndex: Int,
    emptyText: String,
    enabled: Boolean,
    label: (String) -> String,
    onClick: (Int) -> Unit
) {
    if (items.isEmpty()) {
        CenterText(emptyText)
        return
    }
    LazyColumn(modifier = Modifier.fillMaxSize()) {
        itemsIndexed(items) { index, item ->
            Text(
                text = label(item),
                fontWeight = if (index == selectedIndex) FontWeight.Bold else FontWeight.Normal,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier
                    .fillMaxWidth()
                    .background(
                        if (index == selectedIndex) MaterialTheme.colorScheme.secondaryContainer
                        else Color.Transparent
                    )
                    .clickable(enabled = enabled) { onClick(index) }
                    .padding(horizontal = 8.dp, vertical = 12.dp)
            )
            HorizontalDivider()
        }
    }
}

@Composable
private fun RowScope.ToggleButton(
    text: String,
    selected: Boolean,
    enabled: Boolean,
    maxLines: Int = 1,
    onClick: () -> Unit
) {
    val padding = PaddingValues(horizontal = 4.dp)
    val modifier = Modifier.weight(1f)
    if (selected) {
        Button(onClick = onClick, enabled = enabled, contentPadding = padding, modifier = modifier) {
            Text(text, maxLines = maxLines, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
        }
    } else {
        OutlinedButton(onClick = onClick, enabled = enabled, contentPadding = padding, modifier = modifier) {
            Text(text, maxLines = maxLines, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
        }
    }
}

@Composable
private fun RowScope.ControlButton(text: String, enabled: Boolean, onClick: () -> Unit) {
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        contentPadding = PaddingValues(horizontal = 4.dp),
        modifier = Modifier.weight(1f)
    ) {
        Text(text, maxLines = 1)
    }
}

@Composable
private fun CenterText(text: String) {
    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Text(text = text, style = MaterialTheme.typography.bodyLarge)
    }
}

/** z. B. "▶ läuft  1:23 / 3:45"; die Dauer entfällt, wenn sie unbekannt (0) ist. */
private fun playbackLine(playing: Boolean, currentTime: Double, duration: Double): String {
    val time = formatTime(currentTime) + if (duration > 0) " / " + formatTime(duration) else ""
    return (if (playing) "▶ läuft" else "⏸ pausiert") + "  $time"
}

private fun formatTime(seconds: Double): String {
    val total = seconds.toInt().coerceAtLeast(0)
    return "%d:%02d".format(total / 60, total % 60)
}

@Preview(showBackground = true, heightDp = 700)
@Composable
fun RemoteScreenMusicPreview() {
    IRRemoteTheme {
        RemoteScreen(
            server = SERVERS.first(),
            status = "Verbunden mit ${SERVERS.first().url}",
            connected = true,
            appStatus = AppStatus(
                app = RemoteApp.MUSIC,
                radioStation = null,
                radioStations = emptyList(),
                music = MusicStatus(
                    viewMode = "VIEW_MODE_PLAYBACK",
                    albumName = "80er",
                    currentSongName = "02 - Song.mp3",
                    folder = "./80er",
                    directories = emptyList(),
                    files = listOf("01 - Intro.mp3", "02 - Song.mp3", "03 - Outro.mp3"),
                    playing = true,
                    currentTime = 83.0,
                    duration = 225.0,
                    volume = 1.0,
                ),
                video = null,
            ),
            onSend = {},
            onReconnectClick = {},
            onChangeServerClick = {}
        )
    }
}

@Preview(showBackground = true, heightDp = 700)
@Composable
fun RemoteScreenRadioPreview() {
    IRRemoteTheme {
        RemoteScreen(
            server = SERVERS.first(),
            status = "Verbunden mit ${SERVERS.first().url}",
            connected = true,
            appStatus = AppStatus(
                app = RemoteApp.RADIO1,
                radioStation = 2,
                radioStations = listOf(
                    "NDR Info", "NDR Kultur", "NDR 2", "Deutschlandfunk", "Deutschlandfunk Kultur", "N-JOY"
                ),
                music = null,
                video = null,
            ),
            onSend = {},
            onReconnectClick = {},
            onChangeServerClick = {}
        )
    }
}
