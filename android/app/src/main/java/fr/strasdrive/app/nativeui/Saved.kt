package fr.strasdrive.app.nativeui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch

/**
 * Un changement enregistré sur un écran est annoncé à tous les autres : les onglets restent ouverts en mémoire,
 * ils ne se relisent donc pas tout seuls (même règle que publishRefresh sur le site).
 */
class Saved(val path: String, val result: Json) {
    /** « /rides/ » ne compte que pour une course acceptée, terminée ou annulée, pas pour chaque message ou refus. */
    fun touches(vararg prefixes: String) = prefixes.any { path.startsWith(it) && (it != "/rides/" || listOf("/accept", "/complete", "/cancel").any(path::endsWith)) }

    companion object {
        val flow = MutableSharedFlow<Saved>(extraBufferCapacity = 32, onBufferOverflow = BufferOverflow.DROP_OLDEST)
        private val fleetReads = setOf("view", "member", "docs", "owner", "report", "")

        fun publish(method: String, path: String, body: Json?, result: Json) {
            if (method == "GET") return
            // L'espace flotte lit aussi avec POST : seules ses vraies actions comptent.
            if (path == "/fleet" && (body?.s("action") ?: "") in fleetReads) return
            if (path == "/drivers/me/gold/account" && body?.s("action") == "refresh") return
            flow.tryEmit(Saved(path, result))
        }
    }
}

/** Relit l'écran quand un autre écran vient d'enregistrer un changement qui le concerne. */
@Composable
fun OnSaved(vararg prefixes: String, action: suspend (Saved) -> Unit) {
    val current by rememberUpdatedState(action)
    LaunchedEffect(Unit) { Saved.flow.collect { saved -> if (saved.touches(*prefixes)) launch { current(saved) } } }
}
