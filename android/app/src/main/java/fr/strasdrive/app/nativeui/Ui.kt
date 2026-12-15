package fr.strasdrive.app.nativeui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
    /** Espace chauffeur (palette chaude) ou espace client (palette bleu nuit), comme sur le site. */
    var driver by mutableStateOf(false)

    val gold get() = if (driver) rgb(0xEAB308) else rgb(0xE9BD50)
    val goldSoft get() = if (driver) rgb(0xEAB308, 0.12f) else rgb(0xE2B74B, 0.10f)
    val bg get() = if (driver) rgb(0x0C0A09) else rgb(0x0B0D12)
    /** .card du site : #10131B (passager), rgba(18, 20, 28, 0.7) sur le fond chauffeur ≈ #0F1118. */
    val card get() = if (driver) rgb(0x0F1118) else rgb(0x10131B)
    /** --drv-surface (tuiles, pastilles chauffeur). */
    val surface get() = if (driver) rgb(0x1C1917) else rgb(0x1C2532)
    /** Bordure des cartes (.card) : rgba(212, 160, 46, 0.26) des deux côtés. */
    val cardLine = Color(212 / 255f, 160 / 255f, 46 / 255f, 0.26f)
    /** Doré des icônes de tuiles chauffeur. */
    val tileGold = rgb(0xE5B869)
    val raised get() = if (driver) rgb(0x292524) else rgb(0x1A1D26)
    /** --drv-line du site : rgba(250, 250, 249, 0.07) ; côté passager #E2B74B à 22 %. */
    val line get() = if (driver) Color(250 / 255f, 250 / 255f, 249 / 255f, 0.07f) else rgb(0xE2B74B, 0.22f)
    val text get() = if (driver) rgb(0xFAFAF9) else rgb(0xF1F5F9)
    val muted get() = if (driver) Color(0.98f, 0.98f, 0.976f, 0.62f) else rgb(0xAEBACA)
    /** Barre d'onglets du site : #0C0D12, liseré doré 22 % (passager) ou rgba(250, 250, 249, 0.07) (chauffeur). */
    val tabBar = rgb(0x0C0D12)
    val tabLine get() = if (driver) Color(250 / 255f, 250 / 255f, 249 / 255f, 0.07f) else rgb(0xE2B74B, 0.22f)
    /** Statuts du site : --success, --danger, --warning. */
    val danger = rgb(0xDC2626)
    val ok = rgb(0x059669)
    val warning = rgb(0xD97706)
    /** Ligne active des réservations (bleu). */
    val reservation = rgb(0x60A5FA)
    val brandGold = rgb(0xF5B800)
    /** --drv-line-strong / --drv-text-3 / --drv-accent-line du site. */
    val lineStrong get() = if (driver) Color(250 / 255f, 250 / 255f, 249 / 255f, 0.12f) else rgb(0xE2B74B, 0.32f)
    val faint get() = if (driver) Color(250 / 255f, 250 / 255f, 249 / 255f, 0.42f) else rgb(0xAEBACA, 0.7f)
    val accentLine get() = if (driver) rgb(0xEAB308, 0.32f) else rgb(0xE2B74B, 0.32f)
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
    val bgColor = if (filled) (if (danger) Theme.danger else Theme.gold) else (if (danger) Theme.danger.copy(alpha = 0.12f) else Color.White.copy(alpha = 0.06f))
    // .btn-primary : pilule dorée en dégradé ; .btn-secondary : rectangle arrondi 12 px, fond blanc 6 %, bord blanc 12 %.
    val shape = if (filled) CircleShape else RoundedCornerShape(12.dp)
    val brush = if (filled && !danger) androidx.compose.ui.graphics.Brush.linearGradient(listOf(rgb(0xEAB308), rgb(0xCA8A04))) else SolidColor(bgColor)
    Row(
        modifier
            .then(if (fill) Modifier.fillMaxWidth() else Modifier)
            .heightIn(min = 48.dp)
            .scale(if (pressed) 0.98f else 1f)
            .alpha(if (!enabled) 0.5f else if (pressed) 0.85f else 1f)
            .clip(shape)
            .background(brush)
            .then(if (!filled) Modifier.border(1.dp, if (danger) Theme.danger.copy(alpha = 0.4f) else Color.White.copy(alpha = 0.12f), shape) else Modifier)
            .clickable(interactionSource = source, indication = null, enabled = enabled && !loading) {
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
            cursorBrush = SolidColor(Theme.gold),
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
                .border(1.5.dp, if (focused) Theme.gold else Theme.line, RoundedCornerShape(Theme.radiusSm))
                .padding(horizontal = 16.dp, vertical = 14.dp),
        )
    }
}

@Composable
fun ErrorText(message: String) {
    if (message.isNotEmpty()) Text(message, style = txt(14f, color = Theme.danger), modifier = Modifier.fillMaxWidth())
}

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
fun Spinner(color: Color = Theme.gold, size: Dp = 28.dp) {
    CircularProgressIndicator(Modifier.size(size), color = color, strokeWidth = 2.5.dp)
}

@Composable
fun SdSwitchRow(title: String, checked: Boolean, onChange: (Boolean) -> Unit, size: Float = 15f, color: Color = Theme.text) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = txt(size, color = color), modifier = Modifier.weight(1f))
        Switch(
            checked = checked, onCheckedChange = onChange,
            colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = Theme.gold, uncheckedTrackColor = Theme.raised),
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
                    .background(if (on) Theme.gold else Color.Transparent)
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

fun Modifier.tap(onClick: () -> Unit): Modifier = clickable(interactionSource = null, indication = null, onClick = onClick)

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

/** Écran avec grand titre, bouton retour s'il est empilé, contenu défilant. */
@Composable
fun Screen(title: String, showBack: Boolean = true, subtitle: String? = null, content: @Composable ColumnScope.() -> Unit) {
    val nav = LocalNav.current
    Column(Modifier.fillMaxSize().background(Theme.bg)) {
        if (showBack && nav.entries.isNotEmpty()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.clip(CircleShape).clickable { nav.pop() }.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, "Retour", tint = Theme.gold, modifier = Modifier.size(22.dp))
                }
            }
        }
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                .padding(horizontal = if (Theme.driver) 18.dp else 16.dp).padding(top = if (Theme.driver) 28.dp else 24.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            // Titre de page du site : 30 px chauffeur (-0,9), 25,6 px passager (-0,64), sous-titre 15,2 px #94A3B8.
            Column(verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.padding(bottom = if (subtitle != null) 8.dp else 0.dp)) {
                Text(title, style = txt(if (Theme.driver) 30f else 25.6f, FontWeight.Bold, Color.White).copy(letterSpacing = if (Theme.driver) (-0.9).sp else (-0.64).sp))
                if (subtitle != null) Text(subtitle, style = txt(15.2f, color = rgb(0x94A3B8)))
            }
            content()
            Spacer(Modifier.height(24.dp))
        }
    }
}

/** Fenêtre plein écran (équivalent de .sheet iOS). */
@Composable
fun FullSheet(onDismiss: () -> Unit, title: String? = null, closeLabel: String = "Fermer", content: @Composable ColumnScope.() -> Unit) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Column(
            Modifier.fillMaxSize().background(Theme.bg)
                .windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars).imePadding(),
        ) {
            if (title != null) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(title, style = txt(17f, FontWeight.Bold), modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(closeLabel, style = txt(16f, FontWeight.SemiBold, Theme.gold), modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable(onClick = onDismiss).padding(8.dp))
                }
            }
            content()
        }
    }
}

@Composable
fun CloseCircle(onClick: () -> Unit, size: Dp = 36.dp, bg: Color = Color.White.copy(alpha = 0.1f)) {
    Box(Modifier.size(size).clip(CircleShape).background(bg).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
        Icon(Icons.Filled.Close, "Fermer", tint = Theme.text, modifier = Modifier.size(size * 0.5f))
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
                Text(confirm, style = txt(15f, FontWeight.Bold, if (destructive) Theme.danger else Theme.gold))
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(cancel, style = txt(15f, FontWeight.SemiBold, Theme.text)) } },
    )
}

// MARK: Barre d'onglets identique au site

class WebTab(val title: String, val icon: ImageVector)

/** Onglets du site : icônes fines, libellé dessous, trait doré au-dessus de l'onglet actif. */
@Composable
fun WebTabHost(tabs: List<WebTab>, pages: List<@Composable () -> Unit>, selectedState: androidx.compose.runtime.MutableIntState? = null) {
    val own = remember { mutableIntStateOf(0) }
    val sel = selectedState ?: own
    val visited = remember { mutableStateListOf(0) }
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
        Box(Modifier.fillMaxWidth().height(1.dp).background(Theme.tabLine))
        val driver = Theme.driver
        Row(
            Modifier.fillMaxWidth().background(Theme.tabBar).windowInsetsPadding(WindowInsets.navigationBars)
                .padding(horizontal = 8.dp, vertical = 6.dp).height(if (driver) 60.dp else 54.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            tabs.forEachIndexed { i, tab ->
                val on = sel.intValue == i
                // Mesures du site : passager = pastille dorée 10 % (rayon 12), icône 21, texte 9,75 ;
                // chauffeur = icône 22 #EAB308, texte 11,2 blanc, inactifs à 42 %.
                val iconTint = if (driver) (if (on) rgb(0xEAB308) else Color(250 / 255f, 250 / 255f, 249 / 255f, 0.42f))
                    else (if (on) rgb(0xE9BD50) else rgb(0xA8B2C3))
                val labelTint = if (driver) (if (on) rgb(0xFAFAF9) else Color(250 / 255f, 250 / 255f, 249 / 255f, 0.42f))
                    else (if (on) rgb(0xF6D47C) else rgb(0xA8B2C3))
                Box(
                    Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(12.dp))
                        .background(if (on && !driver) rgb(0xE2B74B, 0.10f) else Color.Transparent)
                        .clickable(interactionSource = null, indication = null) {
                            if (!visited.contains(i)) visited.add(i)
                            sel.intValue = i
                        },
                ) {
                    if (on) Box(Modifier.align(Alignment.TopCenter).offset(y = (-6).dp).width(22.dp).height(3.dp).clip(CircleShape).background(Theme.gold))
                    Column(
                        Modifier.fillMaxSize(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(if (driver) 5.dp else 5.dp, Alignment.CenterVertically),
                    ) {
                        Icon(tab.icon, null, tint = iconTint, modifier = Modifier.size(if (driver) 22.dp else 21.dp))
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
