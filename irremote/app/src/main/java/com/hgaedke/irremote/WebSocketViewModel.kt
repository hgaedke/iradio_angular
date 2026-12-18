package com.hgaedke.irremote

import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

private const val TAG = "WebSocketViewModel"
private const val KEY_SERVER_HOST = "server_host"
private const val KEY_STATUS = "status"

/** Nach einem Kommando so lange warten, bis der Status neu abgefragt wird. */
private const val REFRESH_DELAY_MS = 500L

/** Abstand der regelmäßigen Status-Abfragen, solange die App im Vordergrund ist. */
private const val POLL_INTERVAL_MS = 3000L

/**
 * Hält den Zustand der App unabhängig von der Activity.
 *
 * - Überlebt Konfigurationswechsel (z. B. Drehen) als ViewModel.
 * - Ausgewählter Server und Statuszeile liegen im [SavedStateHandle] und werden
 *   wiederhergestellt, falls Android den Prozess im Hintergrund beendet.
 *   Der Status der Gegenstelle wird danach einfach neu abgefragt.
 * - Beendet der User die App regulär (Zurück-Taste, Wegwischen), verwirft Android
 *   den gespeicherten Zustand: Die App startet dann wieder bei der Serverauswahl.
 */
class WebSocketViewModel(private val savedState: SavedStateHandle) : ViewModel() {

    private val client = OkHttpClient()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var webSocket: WebSocket? = null
    private var connectedWhenStopped = false

    var selectedServer by mutableStateOf(
        SERVERS.find { it.host == savedState.get<String>(KEY_SERVER_HOST) }
    )
        private set

    /** Verbindungsstatus als Text. */
    var status by mutableStateOf(savedState.get<String>(KEY_STATUS) ?: "")
        private set

    var connected by mutableStateOf(false)
        private set

    /** Zuletzt empfangener Status der Gegenstelle; null, solange keiner vorliegt. */
    var appStatus by mutableStateOf<AppStatus?>(null)
        private set

    private val refreshRunnable = Runnable { requestStatus() }

    private val pollRunnable = object : Runnable {
        override fun run() {
            requestStatus()
            mainHandler.postDelayed(this, POLL_INTERVAL_MS)
        }
    }

    private fun updateStatus(text: String) {
        status = text
        savedState[KEY_STATUS] = text
    }

    fun connect(server: Server) {
        webSocket?.cancel()
        selectedServer = server
        savedState[KEY_SERVER_HOST] = server.host
        connected = false
        appStatus = null
        updateStatus("Verbinde mit ${server.url} …")
        val request = Request.Builder().url(server.url).build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            // Callbacks kommen von einem OkHttp-Thread: auf den Main-Thread wechseln und
            // Ereignisse einer bereits ersetzten Verbindung ignorieren.
            private fun onMain(ws: WebSocket, action: () -> Unit) {
                mainHandler.post { if (ws === this@WebSocketViewModel.webSocket) action() }
            }

            override fun onOpen(webSocket: WebSocket, response: Response) = onMain(webSocket) {
                connected = true
                updateStatus("Verbunden mit ${server.url}")
                requestStatus()
            }

            override fun onMessage(webSocket: WebSocket, text: String) = onMain(webSocket) {
                val parsed = parseStatus(text)
                if (parsed != null) {
                    appStatus = parsed
                } else {
                    Log.d(TAG, "Nachricht ignoriert: $text")
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) =
                onMain(webSocket) {
                    connected = false
                    updateStatus("Verbindung geschlossen ($code)")
                }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) =
                onMain(webSocket) {
                    connected = false
                    updateStatus("Fehler: ${t.message}")
                }
        })
    }

    fun disconnect() {
        webSocket?.close(1000, "Server gewechselt")
        webSocket = null
        connected = false
        appStatus = null
        selectedServer = null
        savedState.remove<String>(KEY_SERVER_HOST)
        savedState.remove<String>(KEY_STATUS)
        status = ""
    }

    /** Schickt ein Kommando (siehe [Commands]) und fragt kurz danach den neuen Status ab. */
    fun send(message: String) {
        val sent = connected && webSocket?.send(message) == true
        if (!sent) {
            updateStatus("Senden fehlgeschlagen")
            return
        }
        mainHandler.removeCallbacks(refreshRunnable)
        mainHandler.postDelayed(refreshRunnable, REFRESH_DELAY_MS)
    }

    private fun requestStatus() {
        if (connected) webSocket?.send(Commands.STATUS_GET)
    }

    /** App geht in den Hintergrund. */
    fun onAppStopped() {
        connectedWhenStopped = connected
        mainHandler.removeCallbacks(pollRunnable)
    }

    /**
     * App kommt wieder in den Vordergrund: Verbindung wiederherstellen, falls
     * - der Prozess neu erzeugt wurde (Server bekannt, aber noch kein Socket) oder
     * - die Verbindung bestand und während der Hintergrundphase verloren ging.
     * Danach wird der Status wieder regelmäßig abgefragt.
     */
    fun onAppStarted() {
        selectedServer?.let { server ->
            if (webSocket == null || (connectedWhenStopped && !connected)) {
                connect(server)
            }
        }
        connectedWhenStopped = false
        mainHandler.removeCallbacks(pollRunnable)
        mainHandler.post(pollRunnable)
    }

    override fun onCleared() {
        mainHandler.removeCallbacksAndMessages(null)
        webSocket?.close(1000, "App beendet")
        webSocket = null
    }
}
