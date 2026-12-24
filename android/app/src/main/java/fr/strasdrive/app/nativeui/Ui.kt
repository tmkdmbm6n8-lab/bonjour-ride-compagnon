package fr.strasdrive.app.nativeui

import androidx.compose.foundation.clickable as foundationClickable
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.zIndex

// MARK: Thème (couleurs du site)

fun rgb(hex: Long, alpha: Float = 1f): Color = Color(
    red = ((hex shr 16) and 255).toInt() / 255f,
    green = ((hex shr 8) and 255).toInt() / 255f,
    blue = (hex and 255).toInt() / 255f,
    alpha = alpha,
)

object Theme {
    /**
     * Espace chauffeur ou client : même palette partout, noir et blanc. Le vert (validé, paiement, départ), le rouge
     * (refus, arrivée) et l'orange (retard, attention) sont les seules couleurs. Le doré est réservé au logo, à
     * l'itinéraire sur la carte et au badge Gold.
     */
    var driver by mutableStateOf(false)

    val accent = Color.White
    val accentSoft = Color.White.copy(alpha = 0.08f)
    val bg = rgb(0x000000)
    val card = rgb(0x141416)
    val surface = rgb(0x1A1A1D)
    val raised = rgb(0x1A1A1D)
    val line = Color.White.copy(alpha = 0.10f)
    val cardLine = line
    val lineStrong = Color.White.copy(alpha = 0.16f)
    val accentLine = Color.White.copy(alpha = 0.32f)
    val text = Color.White
    val muted = rgb(0xA4A9B4)
    val faint = rgb(0x6F737C)
    val tabBar = card
    val tabLine = Color.White.copy(alpha = 0.08f)
    val danger = rgb(0xFF5C5C)
    val ok = rgb(0x3FBF87)
    val warning = rgb(0xE9A23B)
    /** Couleur du moyen de paiement : espèces en vert, carte en bleu (icône et attente payante). */
    val cardBlue = rgb(0x20C6FF)
    fun payment(cash: Boolean) = if (cash) ok else cardBlue
    /** --drv-radius 20px (cartes) et --drv-radius-sm 14px (champs, petits blocs) côté chauffeur. */
    val radius get() = 20.dp
    val radiusSm get() = if (driver) 14.dp else 12.dp
}

fun txt(size: Float, weight: FontWeight = FontWeight.Normal, color: Color = Theme.text) =
    TextStyle(fontSize = size.sp, fontWeight = weight, color = color)

// MARK: Boutons « pilule » du site : doré plein, ou contour discret

@Composable
fun GoldButton(
    title: String,
    modifier: Modifier = Modifier,
    filled: Boolean = true,
    danger: Boolean = false,
    enabled: Boolean = true,
    loading: Boolean = false,
    icon: ImageVector? = null,
    fill: Boolean = true,
    onClick: () -> Unit,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val fg = if (filled) (if (danger) Color.White else Color.Black) else (if (danger) Theme.danger else Theme.text)
    val bgColor = if (filled) (if (danger) Theme.danger else Theme.accent) else (if (danger) Theme.danger.copy(alpha = 0.12f) else Color.White.copy(alpha = 0.06f))
    // .btn-primary : pilule blanche ; .btn-secondary : rectangle arrondi 12 px, fond blanc 6 %, bord blanc 12 %.
    val shape = if (filled) CircleShape else RoundedCornerShape(12.dp)
    val brush = if (filled && !danger) androidx.compose.ui.graphics.Brush.linearGradient(listOf(rgb(0xFFFFFF), rgb(0xFFFFFF))) else SolidColor(bgColor)
    Row(
        modifier
            .then(if (fill) Modifier.fillMaxWidth() else Modifier)
            .heightIn(min = 48.dp)
            .scale(if (pressed) 0.98f else 1f)
            .alpha(if (!enabled) 0.5f else if (pressed) 0.85f else 1f)
            .clip(shape)
            .background(brush)
            .then(if (!filled) Modifier.border(1.dp, if (danger) Theme.danger.copy(alpha = 0.4f) else Color.White.copy(alpha = 0.12f), shape) else Modifier)
            .foundationClickable(interactionSource = source, indication = null, enabled = enabled && !loading) {
                NativeSound.play("ui-click"); onClick()
            }
            .padding(horizontal = 20.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (loading) {
            CircularProgressIndicator(Modifier.size(20.dp), color = fg, strokeWidth = 2.dp)
        } else {
            if (icon != null) { Icon(icon, null, tint = fg, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)) }
            Text(title, style = txt(if (filled) 16f else 15.2f, FontWeight.SemiBold, fg), textAlign = TextAlign.Center)
        }
    }
}

@Composable
fun SdCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Theme.radius))
            .background(Theme.card)
            .border(1.dp, Theme.cardLine, RoundedCornerShape(Theme.radius))
            .padding(20.dp),
        content = content,
    )
}

@Composable
fun Field(
    title: String,
    value: String,
    onChange: (String) -> Unit,
    secure: Boolean = false,
    keyboard: KeyboardType = KeyboardType.Text,
    singleLine: Boolean = true,
    minHeight: Dp = 52.dp,
) {
    val focus = remember { MutableInteractionSource() }
    val focused by focus.collectIsFocusedAsState()
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(title, style = txt(13.5f, FontWeight.SemiBold, Theme.muted))
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = singleLine,
            // 16 sp minimum : pas de zoom automatique au focus (même règle que le site).
            textStyle = txt(16f),
            cursorBrush = SolidColor(Theme.accent),
            interactionSource = focus,
            visualTransformation = if (secure) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(
                keyboardType = if (secure) KeyboardType.Password else keyboard,
                capitalization = if (keyboard == KeyboardType.Email || secure) KeyboardCapitalization.None else KeyboardCapitalization.Sentences,
                autoCorrectEnabled = keyboard != KeyboardType.Email && !secure,
            ),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = minHeight)
                .clip(RoundedCornerShape(Theme.radiusSm))
                .background(Theme.raised)
                .border(1.5.dp, if (focused) Theme.accent else Theme.line, RoundedCornerShape(Theme.radiusSm))
                .padding(horizontal = 16.dp, vertical = 14.dp),
        )
    }
}

/** Message d'erreur : carte douce, première phrase en gras, le reste en gris. */
@Composable
fun ErrorText(message: String) {
    if (message.isBlank()) return
    val parts = remember(message) { message.trim().split(Regex("(?<=[.!?]) +(?=\\p{Lu})"), 2) }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(rgb(0x1C1516)).border(1.dp, rgb(0x4A2A2C), RoundedCornerShape(18.dp)).padding(horizontal = 15.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(AlertRound, null, tint = rgb(0xFF6B6B), modifier = Modifier.size(22.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(parts[0].removeSuffix("."), style = txt(15f, FontWeight.Bold))
            if (parts.size > 1) Text(parts[1], style = txt(13.5f, color = rgb(0xB3A4A5)))
        }
    }
}
private val AlertRound = lucide("alert-round", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0 -18", "M12 7.5v5.2", "M12 16.3h.01")

@Composable
fun OkText(message: String) {
    if (message.isNotEmpty()) Text(message, style = txt(14f, color = Theme.ok))
}

@Composable
fun InfoRow(title: String, value: String = "") {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        Text(title, style = txt(15f, color = Theme.muted))
        Spacer(Modifier.weight(1f).width(12.dp))
        Text(value, style = txt(15f, color = Color.White), textAlign = TextAlign.End, modifier = Modifier.weight(2f, fill = false))
    }
}

@Composable
fun Spinner(color: Color = Theme.accent, size: Dp = 28.dp) {
    CircularProgressIndicator(Modifier.size(size), color = color, strokeWidth = 2.5.dp)
}

@Composable
fun SdSwitchRow(title: String, checked: Boolean, onChange: (Boolean) -> Unit, size: Float = 15f, color: Color = Theme.text) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = txt(size, color = color), modifier = Modifier.weight(1f))
        Switch(
            checked = checked, onCheckedChange = onChange,
            colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = Theme.ok, uncheckedTrackColor = Theme.raised),
        )
    }
}

/** Sélecteur segmenté (équivalent du Picker iOS en style segmenté). */
@Composable
fun <T> Segmented(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Theme.raised).padding(3.dp),
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        for ((value, label) in options) {
            val on = value == selected
            Box(
                Modifier.weight(1f).clip(RoundedCornerShape(8.dp))
                    .background(if (on) Theme.accent else Color.Transparent)
                    .clickable { onSelect(value) }
                    .padding(vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, style = txt(13.5f, FontWeight.SemiBold, if (on) Color.Black else Theme.text), maxLines = 1)
            }
        }
    }
}

@Composable
fun ChevronRow(title: String, subtitle: String? = null, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Theme.radiusSm)).background(Theme.card).border(1.dp, Theme.line, RoundedCornerShape(Theme.radiusSm)).clickable(onClick = onClick).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = txt(15.5f))
            if (subtitle != null) Text(subtitle, style = txt(12.5f, color = Theme.muted))
        }
        Text("›", style = txt(20f, color = Theme.muted))
    }
}

/** Bloque les touchers vers ce qui est dessous (écrans empilés, fenêtres). */
fun Modifier.blockTouches(): Modifier = pointerInput(Unit) {
    awaitPointerEventScope { while (true) awaitPointerEvent() }
}

/** Appui avec le son du site : remplace « clickable » dans toute l'interface native. */
fun Modifier.clickable(enabled: Boolean = true, onClick: () -> Unit): Modifier = silentClickable(enabled) { NativeSound.play("ui-click"); onClick() }

/** Boutons qui ont leur propre son (accepter, refuser, en ligne, fermer). */
fun Modifier.silentClickable(enabled: Boolean = true, onClick: () -> Unit): Modifier = foundationClickable(enabled = enabled, onClick = onClick)

fun Modifier.tap(onClick: () -> Unit): Modifier = foundationClickable(interactionSource = null, indication = null, onClick = onClick)

// MARK: Pile de navigation (équivalent de NavigationView / NavigationLink)

class NavEntry(val id: Int, val title: String?, val content: @Composable () -> Unit)

class NavStack {
    val entries = mutableStateListOf<NavEntry>()
    private var next = 0
    fun push(title: String? = null, content: @Composable () -> Unit) { entries.add(NavEntry(++next, title, content)) }
    fun pop() { if (entries.isNotEmpty()) entries.removeAt(entries.lastIndex) }
    fun popToRoot() { entries.clear() }
}

val LocalNav = staticCompositionLocalOf { NavStack() }

/** Vrai pour l'onglet affiché : seul celui-ci répond au bouton retour d'Android. */
val LocalTabActive = androidx.compose.runtime.compositionLocalOf { true }

/** Onglet quitté : au retour, il montre toujours sa première page (menus). */
@Composable
fun ResetWhenLeft(stack: NavStack) {
    val active = LocalTabActive.current
    androidx.compose.runtime.LaunchedEffect(active) { if (!active) stack.popToRoot() }
}

/**
 * La racine reste en place (son état est gardé) et les écrans poussés s'empilent par-dessus,
 * comme dans une NavigationView iOS.
 */
@Composable
fun NavHost(stack: NavStack, root: @Composable () -> Unit) {
    CompositionLocalProvider(LocalNav provides stack) {
        BackHandler(enabled = stack.entries.isNotEmpty() && LocalTabActive.current) { stack.pop() }
        Box(Modifier.fillMaxSize()) {
            root()
            stack.entries.forEachIndexed { index, entry ->
                androidx.compose.runtime.key(entry.id) {
                    val top = index == stack.entries.lastIndex
                    Box(Modifier.fillMaxSize().zIndex(index + 1f).background(Theme.bg).blockTouches().alpha(if (top) 1f else 0f)) {
                        entry.content()
                    }
                }
            }
        }
    }
}

/** Titre et X sur la même ligne, collés sous la barre d'état. */
@Composable
fun PageHeader(title: String, action: (@Composable () -> Unit)? = null, onClose: (() -> Unit)?) {
    Row(Modifier.fillMaxWidth().heightIn(min = 62.dp).padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = txt(if (title.length > 24) 22f else 28f, FontWeight.Bold, Color.White), modifier = Modifier.weight(1f).padding(end = 12.dp), maxLines = 2, overflow = TextOverflow.Ellipsis)
        action?.invoke()
        if (onClose != null) CloseCircle(onClose)
    }
}

/** Page : le titre et le X restent en haut, seul le contenu défile. Le X apparaît dès que la page a été ouverte depuis une autre. */
@Composable
fun Screen(title: String, showBack: Boolean = true, subtitle: String? = null, onClose: (() -> Unit)? = null, action: (@Composable () -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val nav = LocalNav.current
    Column(Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars)) {
        PageHeader(title, action, onClose ?: if (showBack && nav.entries.isNotEmpty()) { { nav.pop() } } else null)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(top = 4.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            if (subtitle != null) Text(subtitle, style = txt(15.2f, color = rgb(0xA4A9B4)))
            content()
            Spacer(Modifier.height(24.dp))
        }
    }
}

/** Même page, mais les lignes sont construites au fil du défilement : une liste de 300 trains s'ouvre aussitôt. */
@Composable
fun LazyScreen(title: String, action: (@Composable () -> Unit)? = null, content: androidx.compose.foundation.lazy.LazyListScope.() -> Unit) {
    Column(Modifier.fillMaxSize().background(Theme.bg).windowInsetsPadding(WindowInsets.statusBars)) {
        PageHeader(title, action, null)
        androidx.compose.foundation.lazy.LazyColumn(
            Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 40.dp), verticalArrangement = Arrangement.spacedBy(16.dp), content = content,
        )
    }
}

/** Fenêtre plein écran (équivalent de .sheet iOS). */
@Composable
fun FullSheet(onDismiss: () -> Unit, title: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Column(
            Modifier.fillMaxSize().background(Theme.bg)
                .windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars).imePadding(),
        ) {
            if (title != null) PageHeader(title, onClose = onDismiss)
            content()
        }
    }
}

@Composable
fun CloseCircle(onClick: () -> Unit) {
    CloseMark(Modifier.silentClickable { NativeSound.play("offer-dismissed"); onClick() })
}

/** Dessin du X, le même partout dans l'app. */
@Composable
fun CloseMark(modifier: Modifier = Modifier, label: String = "Fermer") {
    Box(Modifier.size(44.dp).clip(CircleShape).background(rgb(0x1A1A1D)).border(1.dp, rgb(0x2F2F33), CircleShape).then(modifier), contentAlignment = Alignment.Center) {
        Icon(Lucide.X, label, tint = Color.White, modifier = Modifier.size(28.dp))
    }
}

/** Boîte de confirmation (équivalent de Alert iOS avec bouton destructeur). */
@Composable
fun ConfirmDialog(
    title: String,
    message: String? = null,
    confirm: String,
    cancel: String = "Annuler",
    destructive: Boolean = true,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Theme.card,
        titleContentColor = Theme.text,
        textContentColor = Theme.muted,
        title = { Text(title, style = txt(18f, FontWeight.Bold)) },
        text = message?.let { { Text(it, style = txt(15f, color = Theme.muted)) } },
        confirmButton = {
            TextButton(onClick = { onDismiss(); onConfirm() }) {
                Text(confirm, style = txt(15f, FontWeight.Bold, if (destructive) Theme.danger else Theme.accent))
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(cancel, style = txt(15f, FontWeight.SemiBold, Theme.text)) } },
    )
}

// MARK: Barre d'onglets identique au site

class WebTab(val title: String, val icon: ImageVector, val badge: () -> Int = { 0 })

/** Onglets du site : icônes fines, libellé dessous, trait doré au-dessus de l'onglet actif. */
@Composable
fun WebTabHost(tabs: List<WebTab>, pages: List<@Composable () -> Unit>, selectedState: androidx.compose.runtime.MutableIntState? = null) {
    val own = remember { mutableIntStateOf(0) }
    val sel = selectedState ?: own
    val visited = remember { mutableStateListOf(0) }
    androidx.compose.runtime.LaunchedEffect(sel.intValue) { if (!visited.contains(sel.intValue)) visited.add(sel.intValue) }
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            pages.forEachIndexed { i, page ->
                if (visited.contains(i)) {
                    val on = sel.intValue == i
                    Box(Modifier.fillMaxSize().zIndex(if (on) 1f else 0f).alpha(if (on) 1f else 0f).then(if (on) Modifier else Modifier.blockTouches())) {
                        CompositionLocalProvider(LocalTabActive provides on) { page() }
                    }
                }
            }
        }
        // Clavier ouvert : la barre lui laisse la place au lieu de monter au-dessus.
        val density = androidx.compose.ui.platform.LocalDensity.current
        val ime = WindowInsets.ime
        val typing by remember(density) { androidx.compose.runtime.derivedStateOf { ime.getBottom(density) > 0 } }
        if (!typing) Box(Modifier.fillMaxWidth().height(1.dp).background(Theme.tabLine))
        val driver = Theme.driver
        if (!typing) Row(
            Modifier.fillMaxWidth().background(Theme.tabBar).windowInsetsPadding(WindowInsets.navigationBars)
                .padding(horizontal = 8.dp, vertical = 6.dp).height(if (driver) 60.dp else 54.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            tabs.forEachIndexed { i, tab ->
                val on = sel.intValue == i
                // Mesures du site : passager = pastille dorée 10 % (rayon 12), icône 21, texte 9,75 ;
                // chauffeur = icône 22 #EAB308, texte 11,2 blanc, inactifs à 42 %.
                val iconTint = if (driver) (if (on) rgb(0xFFFFFF) else Color(250 / 255f, 250 / 255f, 249 / 255f, 0.42f))
                    else (if (on) rgb(0xFFFFFF) else rgb(0xA4A9B4))
                val labelTint = if (driver) (if (on) rgb(0xFFFFFF) else Color(250 / 255f, 250 / 255f, 249 / 255f, 0.42f))
                    else (if (on) rgb(0xFFFFFF) else rgb(0xA4A9B4))
                Box(
                    Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(12.dp))
                        .background(if (on && !driver) rgb(0xFFFFFF, 0.10f) else Color.Transparent)
                        .foundationClickable(interactionSource = null, indication = null) {
                            NativeSound.play("ui-click")
                            if (!visited.contains(i)) visited.add(i)
                            sel.intValue = i
                        },
                ) {
                    if (on) Box(Modifier.align(Alignment.TopCenter).offset(y = (-6).dp).width(22.dp).height(3.dp).clip(CircleShape).background(Theme.accent))
                    Column(
                        Modifier.fillMaxSize(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(if (driver) 5.dp else 5.dp, Alignment.CenterVertically),
                    ) {
                        Box {
                            Icon(tab.icon, null, tint = iconTint, modifier = Modifier.size(if (driver) 22.dp else 21.dp))
                            val count = tab.badge()
                            if (count > 0) Box(
                                Modifier.align(Alignment.TopEnd).offset(x = 9.dp, y = (-6).dp).size(17.dp).clip(CircleShape).background(rgb(0xFF3B30)),
                                contentAlignment = Alignment.Center,
                            ) { Text("$count", style = txt(10.5f, FontWeight.Bold, Color.White).copy(lineHeight = 11.sp)) }
                        }
                        Text(
                            tab.title, maxLines = 1,
                            style = txt(if (driver) 11.2f else 9.75f, if (on && !driver) FontWeight.SemiBold else FontWeight.Medium, labelTint)
                                .copy(letterSpacing = if (driver) 0.sp else (-0.195).sp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun SectionTitle(text: String, size: Float = 13f) {
    Text(text.uppercase(), style = txt(size, FontWeight.Bold, Theme.muted).copy(letterSpacing = 1.sp))
}

@Composable
fun Centered(content: @Composable BoxScope.() -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center, content = content)
}

@Composable
fun Pill(text: String, color: Color, size: TextUnit = 11.5.sp) {
    Text(
        text, style = TextStyle(fontSize = size, fontWeight = FontWeight.Bold, color = color),
        modifier = Modifier.clip(CircleShape).background(color.copy(alpha = 0.15f)).padding(horizontal = 9.dp, vertical = 3.dp),
    )
}

@Composable
fun RowScope.Grow() = Spacer(Modifier.weight(1f))

val ScreenPadding = PaddingValues(16.dp)

/** Icône lucide (traits de 2 px, bouts arrondis), dessinée comme sur le site. */
fun lucide(name: String, vararg paths: String, stroke: Float = 2f): androidx.compose.ui.graphics.vector.ImageVector {
    val b = androidx.compose.ui.graphics.vector.ImageVector.Builder(name = name, defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
    for (d in paths) {
        b.addPath(
            pathData = androidx.compose.ui.graphics.vector.PathParser().parsePathString(d).toNodes(),
            fill = null,
            stroke = SolidColor(Color.Black),
            strokeLineWidth = stroke,
            strokeLineCap = androidx.compose.ui.graphics.StrokeCap.Round,
            strokeLineJoin = androidx.compose.ui.graphics.StrokeJoin.Round,
        )
    }
    return b.build()
}
