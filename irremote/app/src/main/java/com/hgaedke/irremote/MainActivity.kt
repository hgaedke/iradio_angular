package com.hgaedke.irremote

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.hgaedke.irremote.ui.theme.IRRemoteTheme

private const val SERVER_PORT = 8081

data class Server(val name: String, val host: String) {
    val url: String get() = "ws://$host:$SERVER_PORT"
}

val SERVERS = listOf(
    Server("Internet Radio", "192.168.178.39"),
    Server("Test Computer", "192.168.178.21"),
)

class MainActivity : ComponentActivity() {

    private val viewModel: WebSocketViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            IRRemoteTheme {
                Scaffold(modifier = Modifier.fillMaxSize()) { innerPadding ->
                    val server = viewModel.selectedServer
                    val modifier = Modifier.padding(innerPadding)
                    if (server == null) {
                        ServerSelectionScreen(
                            servers = SERVERS,
                            onServerSelected = viewModel::connect,
                            modifier = modifier
                        )
                    } else {
                        BackHandler(onBack = viewModel::disconnect)
                        RemoteScreen(
                            server = server,
                            status = viewModel.status,
                            connected = viewModel.connected,
                            appStatus = viewModel.appStatus,
                            onSend = viewModel::send,
                            onReconnectClick = { viewModel.connect(server) },
                            onChangeServerClick = viewModel::disconnect,
                            modifier = modifier
                        )
                    }
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        viewModel.onAppStarted()
    }

    override fun onStop() {
        viewModel.onAppStopped()
        super.onStop()
    }
}

@Composable
fun ServerSelectionScreen(
    servers: List<Server>,
    onServerSelected: (Server) -> Unit,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(text = "Server auswählen", style = MaterialTheme.typography.headlineSmall)
        Spacer(modifier = Modifier.height(24.dp))
        servers.forEach { server ->
            Button(
                onClick = { onServerSelected(server) },
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 6.dp)
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(server.name)
                    Text(
                        text = "${server.host}:$SERVER_PORT",
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
fun ServerSelectionScreenPreview() {
    IRRemoteTheme {
        ServerSelectionScreen(servers = SERVERS, onServerSelected = {})
    }
}
