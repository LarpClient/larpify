import { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  PanelLeft,
  PanelRight,
  RotateCcw,
  SlidersHorizontal,
  X,
  Eye,
  EyeOff,
  LayoutGrid,
  PlaySquare,
  Sparkles,
  Minus,
  Plus,
  Copy,
  Download,
  Image as ImageIcon,
  Trash2,
  Palette,
  Wand2,
  Bookmark,
} from 'lucide-react';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { useT } from '@/i18n';
import { Toggle } from '@/components/QueueList';
import { clearBackdropBlob, IDB_BACKDROP_SENTINEL, saveBackdropBlob } from '@/lib/backdropStore';
import {
  DEFAULT_GUI_LAYOUT,
  GUI_LIMITS,
  GUI_PRESETS,
  decodeHudCode,
  encodeHudCode,
  moveGuiPanel,
  movePlayerSection,
  sanitizeGuiLayout,
  type GuiLayoutConfig,
  type GuiPanelId,
  type GuiPlayerSectionId,
} from '@/theme/guiLayout';
import {
  DEFAULT_CUSTOM_COLORS,
  QUICK_COLOR_SWATCHES,
  generateShadedColors,
  sanitizeCustomColors,
  type CustomColorsConfig,
} from '@/theme/customColors';
import { cn } from '@/lib/utils';
import { SavedLooks } from './SavedLooks';

type NumericKey = keyof typeof GUI_LIMITS;
type EditorTab = 'hud' | 'layout' | 'style' | 'colors' | 'mine';

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (next: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[var(--fg)]">{label}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={value <= min}
            onClick={() => onChange(Math.max(min, value - step))}
            aria-label={`${label} -`}
            className="rounded bg-[var(--surface-2)] p-0.5 text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] disabled:opacity-30"
          >
            <Minus className="h-3 w-3" />
          </button>
          <span className="w-12 text-center font-mono text-[11px] font-semibold tabular-nums text-[var(--fg-muted)]">
            {value}{unit}
          </span>
          <button
            type="button"
            disabled={value >= max}
            onClick={() => onChange(Math.min(max, value + step))}
            aria-label={`${label} +`}
            className="rounded bg-[var(--surface-2)] p-0.5 text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] disabled:opacity-30"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--pct': `${pct}%` } as React.CSSProperties}
        className="range"
      />
    </div>
  );
}

export function GuiEditorDrawer() {
  const open = useUi((s) => s.guiEditorOpen);
  const setOpen = useUi((s) => s.setGuiEditorOpen);
  const rightPanel = useUi((s) => s.rightPanel);
  const setRightPanel = useUi((s) => s.setRightPanel);
  const rawGui = useSettings((s) => s.guiLayout);
  const rawColors = useSettings((s) => s.customColors);
  const sidebarCollapsed = useSettings((s) => s.sidebarCollapsed);
  const customBackdropUrl = useSettings((s) => s.customBackdropUrl);
  const customBackdropBlur = useSettings((s) => s.customBackdropBlur);
  const customBackdropDim = useSettings((s) => s.customBackdropDim);
  const setSettings = useSettings((s) => s.set);
  const t = useT();
  const [dockSide, setDockSide] = useState<'right' | 'left'>('right');
  const [tab, setTab] = useState<EditorTab>('hud');
  const [importOpen, setImportOpen] = useState(false);
  const [importCode, setImportCode] = useState('');
  const [backdropInput, setBackdropInput] = useState('');
  const backdropFileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const cfg = sanitizeGuiLayout(rawGui);
  const colors = sanitizeCustomColors(rawColors);

  const updateColors = (patch: Partial<CustomColorsConfig>) => {
    setSettings({
      customColors: sanitizeCustomColors({ ...colors, ...patch }),
    });
  };

  const update = (patch: Partial<GuiLayoutConfig>) => {
    setSettings({
      guiLayout: sanitizeGuiLayout({ ...cfg, ...patch, customized: true }),
    });
  };

  const applyPreset = (presetConfig: Partial<GuiLayoutConfig>) => {
    setSettings({
      guiLayout: sanitizeGuiLayout({
        ...DEFAULT_GUI_LAYOUT,
        ...presetConfig,
      }),
    });
  };

  const reset = () => {
    setSettings({
      guiLayout: sanitizeGuiLayout(DEFAULT_GUI_LAYOUT),
      customColors: { ...DEFAULT_CUSTOM_COLORS },
    });
  };

  const panelLabel = (id: GuiPanelId) => {
    if (id === 'sidebar') return t('gui.panel.sidebar');
    if (id === 'main') return t('gui.panel.main');
    return t('gui.panel.right');
  };

  const playerSecLabel = (id: GuiPlayerSectionId) => {
    if (id === 'track') return t('gui.psec.track');
    if (id === 'controls') return t('gui.psec.controls');
    return t('gui.psec.tools');
  };

  const renderSlider = (key: NumericKey, label: string, unit: string) => {
    const { min, max, step } = GUI_LIMITS[key];
    return (
      <SliderRow
        key={key}
        label={label}
        value={cfg[key]}
        min={min}
        max={max}
        step={step}
        unit={unit}
        onChange={(v) => update({ [key]: v })}
      />
    );
  };

  const tabs: Array<{ id: EditorTab; label: string; icon: typeof PlaySquare }> = [
    { id: 'hud', label: t('gui.tab.hud'), icon: PlaySquare },
    { id: 'layout', label: t('gui.tab.layout'), icon: LayoutGrid },
    { id: 'style', label: t('gui.tab.style'), icon: Sparkles },
    { id: 'colors', label: t('gui.tab.colors'), icon: Palette },
    { id: 'mine', label: t('gui.tab.mine'), icon: Bookmark },
  ];

  return (
    <aside
      aria-label={t('gui.title')}
      className={cn(
        'glass fixed top-14 z-[80] flex max-h-[calc(100vh-8.5rem)] w-[364px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-[var(--border)] shadow-[var(--shadow)]',
        'max-md:inset-x-2 max-md:bottom-2 max-md:top-auto max-md:max-h-[48dvh] max-md:w-auto max-md:max-w-none',
        dockSide === 'right' ? 'right-4' : 'left-4',
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 shrink-0 accent-text" />
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-bold">{t('gui.title')}</h2>
            <p className="truncate text-[11px] text-[var(--fg-muted)]">{t('gui.liveHint')}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setDockSide((s) => (s === 'right' ? 'left' : 'right'))}
            title={dockSide === 'right' ? t('gui.moveLeft') : t('gui.moveRight')}
            aria-label={dockSide === 'right' ? t('gui.moveLeft') : t('gui.moveRight')}
            className="btn-ghost p-1.5"
          >
            {dockSide === 'right' ? <PanelLeft className="h-4 w-4" /> : <PanelRight className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t('common.close')}
            className="btn-ghost p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Quick Presets */}
      <div className="border-b border-[var(--border)] px-4 py-2.5">
        <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.presets')}</div>
        <div className="grid grid-cols-4 gap-1">
          {GUI_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.config)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)]/80 px-1.5 py-1.5 text-[11px] font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--surface-hover)]"
            >
              {t(`gui.preset.${p.id}` as const)}
            </button>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-5 gap-1 border-b border-[var(--border)] p-2">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            type="button"
            data-active={tab === tb.id}
            onClick={() => setTab(tb.id)}
            className="chip flex flex-col items-center justify-center gap-1 !rounded-xl !px-1 !py-1.5 text-[11px]"
          >
            <tb.icon className="h-3.5 w-3.5" />
            <span className="truncate">{tb.label}</span>
          </button>
        ))}
      </div>

      {/* Scrollable tab body */}
      <div className="scroll-area space-y-4 p-4">
        {tab === 'mine' && <SavedLooks />}
        {tab === 'hud' && (
          <>
            {/* Player bar position & dock mode */}
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.playerBar')}</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-active={cfg.playerPosition === 'bottom'}
                  onClick={() => update({ playerPosition: 'bottom' })}
                  className="chip flex items-center justify-center gap-1.5 !py-2 text-xs"
                >
                  <ArrowDown className="h-3.5 w-3.5" /> {t('gui.playerBottom')}
                </button>
                <button
                  type="button"
                  data-active={cfg.playerPosition === 'top'}
                  onClick={() => update({ playerPosition: 'top' })}
                  className="chip flex items-center justify-center gap-1.5 !py-2 text-xs"
                >
                  <ArrowUp className="h-3.5 w-3.5" /> {t('gui.playerTop')}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-active={!cfg.playerFloating && cfg.playerWidthPct === 100}
                  onClick={() => update({ playerFloating: false, playerWidthPct: 100 })}
                  className="chip !py-1.5 text-xs"
                >
                  {t('gui.playerDocked')}
                </button>
                <button
                  type="button"
                  data-active={cfg.playerFloating || cfg.playerWidthPct < 100}
                  onClick={() => update({ playerFloating: true })}
                  className="chip !py-1.5 text-xs"
                >
                  {t('gui.playerFloating')}
                </button>
              </div>
            </div>

            {/* HUD size & scaling sliders */}
            <div className="space-y-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.hudSize')}</span>
              {renderSlider('playerWidthPct', t('gui.playerWidth'), '%')}
              {renderSlider('playerHeight', t('gui.playerHeight'), 'px')}
              {renderSlider('playerScale', t('gui.playerScale'), '%')}
              {renderSlider('playerArtSize', t('gui.playerArtSize'), 'px')}
              {renderSlider('playerRadius', t('gui.playerRadius'), 'px')}
              {renderSlider('progressHeight', t('gui.progressHeight'), 'px')}
              {renderSlider('volumeWidth', t('gui.volumeWidth'), 'px')}
            </div>

            {/* Order of sections inside PlayerBar */}
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.playerSections')}</span>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-2">
                {cfg.playerSectionOrder.map((sec, idx) => (
                  <div
                    key={sec}
                    className={cn(
                      'flex flex-col items-center justify-between gap-2 rounded-lg border px-1.5 py-2 text-center',
                      sec === 'controls'
                        ? 'border-[var(--accent)]/40 bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))]'
                        : 'border-[var(--border)] bg-[var(--surface)]',
                    )}
                  >
                    <span className="text-[11px] font-semibold leading-tight">{playerSecLabel(sec)}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => update({ playerSectionOrder: movePlayerSection(cfg.playerSectionOrder, sec, -1) })}
                        aria-label={`${playerSecLabel(sec)} ←`}
                        className="rounded-md bg-[var(--surface-2)] p-1 text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-30"
                      >
                        <ArrowLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === 2}
                        onClick={() => update({ playerSectionOrder: movePlayerSection(cfg.playerSectionOrder, sec, 1) })}
                        aria-label={`${playerSecLabel(sec)} →`}
                        className="rounded-md bg-[var(--surface-2)] p-1 text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-30"
                      >
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* HUD Element visibility toggles */}
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.hudElements')}</span>
              <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 p-3">
                {(
                  [
                    ['showPlayerArt', 'gui.showPlayerArt'],
                    ['showPlayerLike', 'gui.showPlayerLike'],
                    ['showPlayerSpeed', 'gui.showPlayerSpeed'],
                    ['showPlayerSleep', 'gui.showPlayerSleep'],
                    ['showPlayerPanels', 'gui.showPlayerPanels'],
                    ['showPlayerVolume', 'gui.showPlayerVolume'],
                    ['showPlayerMini', 'gui.showPlayerMini'],
                    ['showPlayerFullscreen', 'gui.showPlayerFullscreen'],
                    ['showPlayerDj', 'gui.showPlayerDj'],
                  ] as const
                ).map(([key, labelKey]) => (
                  <div key={key} className="flex items-center justify-between text-xs">
                    <span className="font-medium">{t(labelKey)}</span>
                    <Toggle checked={cfg[key]} onChange={(v) => update({ [key]: v })} label={t(labelKey)} />
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'layout' && (
          <>
            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.positions')}</span>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-2">
                {cfg.panelOrder.map((panel, idx) => (
                  <div
                    key={panel}
                    className={cn(
                      'flex flex-col items-center justify-between gap-2 rounded-lg border px-1.5 py-2 text-center',
                      panel === 'main'
                        ? 'border-[var(--accent)]/40 bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))]'
                        : 'border-[var(--border)] bg-[var(--surface)]',
                    )}
                  >
                    <span className="text-[11px] font-semibold leading-tight">{panelLabel(panel)}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => update({ panelOrder: moveGuiPanel(cfg.panelOrder, panel, -1) })}
                        aria-label={`${panelLabel(panel)} ←`}
                        className="rounded-md bg-[var(--surface-2)] p-1 text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-30"
                      >
                        <ArrowLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === 2}
                        onClick={() => update({ panelOrder: moveGuiPanel(cfg.panelOrder, panel, 1) })}
                        aria-label={`${panelLabel(panel)} →`}
                        className="rounded-md bg-[var(--surface-2)] p-1 text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-30"
                      >
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.panelVisibility')}</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRightPanel(rightPanel ? null : 'nowPlaying')}
                  className="chip flex items-center justify-center gap-1.5 !py-2 text-xs"
                  data-active={!!rightPanel}
                >
                  {rightPanel ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {t('gui.panel.right')}
                </button>
                <button
                  type="button"
                  onClick={() => setSettings({ sidebarCollapsed: !sidebarCollapsed })}
                  className="chip flex items-center justify-center gap-1.5 !py-2 text-xs"
                  data-active={!sidebarCollapsed}
                >
                  {!sidebarCollapsed ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {t('gui.panel.sidebar')}
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.sizes')}</span>
              {renderSlider('sidebarWidth', t('gui.sidebarWidth'), 'px')}
              {renderSlider('rightPanelWidth', t('gui.rightPanelWidth'), 'px')}
              {renderSlider('panelGap', t('gui.panelGap'), 'px')}
            </div>
          </>
        )}

        {tab === 'style' && (
          <div className="space-y-4">
            <div className="space-y-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.styleSection')}</span>
              {renderSlider('uiScale', t('gui.uiScale'), '%')}
              {renderSlider('cardRadius', t('gui.cardRadius'), 'px')}
              {renderSlider('cardWidth', t('gui.cardWidth'), 'px')}
              {renderSlider('glassBlur', t('gui.glassBlur'), 'px')}
            </div>

            {/* Custom Lucid backdrop (image / GIF / video) */}
            <div className="space-y-2.5 border-t border-[var(--border)] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.backdropTitle')}</span>
                {customBackdropUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      void clearBackdropBlob();
                      setSettings({ customBackdropUrl: '' });
                      setBackdropInput('');
                    }}
                    className="flex items-center gap-1 text-[11px] font-medium text-red-400 hover:underline"
                  >
                    <Trash2 className="h-3 w-3" /> {t('gui.backdropClear')}
                  </button>
                )}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={backdropInput}
                  onChange={(e) => setBackdropInput(e.target.value)}
                  placeholder={t('gui.backdropPlaceholder')}
                  className="input !py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const u = backdropInput.trim();
                    if (!u) return;
                    const isVideo = /\.(mp4|webm|ogg)(\?|#|$)/i.test(u);
                    setSettings({ customBackdropUrl: u, customBackdropType: isVideo ? 'video' : 'image' });
                  }}
                  className="chip shrink-0 !px-2.5 !py-1.5 text-xs"
                >
                  OK
                </button>
              </div>
              <input
                ref={backdropFileRef}
                type="file"
                accept="image/*,video/mp4,video/webm"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const kind = file.type.startsWith('video/') ? 'video' : 'image';
                  void saveBackdropBlob(file).then((ok) => {
                    if (ok) {
                      // Toggle sentinel cleanly so ArtBackdrop reloads even when replacing one local file with another.
                      setSettings({ customBackdropUrl: '', customBackdropType: kind });
                      queueMicrotask(() => {
                        useSettings.getState().set({ customBackdropUrl: IDB_BACKDROP_SENTINEL, customBackdropType: kind });
                      });
                    } else {
                      useUi.getState().toast(t('common.error'), 'error');
                    }
                  });
                }}
              />
              <button
                type="button"
                onClick={() => backdropFileRef.current?.click()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 px-3 py-2 text-xs font-medium hover:bg-[var(--surface-hover)]"
              >
                <ImageIcon className="h-3.5 w-3.5" /> {t('gui.backdropPickFile')}
              </button>
              {customBackdropUrl && (
                <div className="space-y-2.5 pt-1">
                  <SliderRow
                    label={t('gui.backdropBlur')}
                    value={customBackdropBlur}
                    min={0}
                    max={40}
                    step={2}
                    unit="px"
                    onChange={(v) => setSettings({ customBackdropBlur: v })}
                  />
                  <SliderRow
                    label={t('gui.backdropDim')}
                    value={customBackdropDim}
                    min={0}
                    max={85}
                    step={5}
                    unit="%"
                    onChange={(v) => setSettings({ customBackdropDim: v })}
                  />
                </div>
              )}
            </div>

            {/* Export / Import HUD Preset Code */}
            <div className="space-y-2 border-t border-[var(--border)] pt-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.shareTitle')}</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const code = encodeHudCode(cfg);
                    void navigator.clipboard?.writeText(code).then(
                      () => useUi.getState().toast(t('gui.codeCopied'), 'success'),
                      () => { setImportCode(code); setImportOpen(true); },
                    );
                  }}
                  className="chip flex items-center justify-center gap-1.5 !py-2 text-xs"
                >
                  <Copy className="h-3.5 w-3.5" /> {t('gui.copyCode')}
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen((v) => !v)}
                  className="chip flex items-center justify-center gap-1.5 !py-2 text-xs"
                >
                  <Download className="h-3.5 w-3.5" /> {t('gui.importCode')}
                </button>
              </div>
              {importOpen && (
                <div className="space-y-1.5 pt-1">
                  <textarea
                    rows={3}
                    value={importCode}
                    onChange={(e) => setImportCode(e.target.value)}
                    placeholder="LARPIFY-HUD:..."
                    className="input !py-2 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const decoded = decodeHudCode(importCode);
                      if (!decoded) {
                        useUi.getState().toast(t('gui.codeInvalid'), 'error');
                        return;
                      }
                      setSettings({ guiLayout: decoded });
                      setImportCode('');
                      setImportOpen(false);
                      useUi.getState().toast(t('gui.codeApplied'), 'success');
                    }}
                    className="btn-accent w-full py-1.5 text-xs"
                  >
                    {t('gui.applyCode')}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'colors' && (() => {
          const previewShades = generateShadedColors(colors.seedColor);
          const colorSlots: Array<{ key: 'accent' | 'bg' | 'surface' | 'sidebar' | 'playerBar' | 'text' | 'border'; label: string }> = [
            { key: 'accent', label: t('gui.color.accent') },
            { key: 'bg', label: t('gui.color.bg') },
            { key: 'surface', label: t('gui.color.surface') },
            { key: 'sidebar', label: t('gui.color.sidebar') },
            { key: 'playerBar', label: t('gui.color.playerBar') },
            { key: 'text', label: t('gui.color.text') },
            { key: 'border', label: t('gui.color.border') },
          ];

          return (
            <div className="space-y-4">
              {/* Enable toggle */}
              <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 px-3 py-2.5">
                <div className="min-w-0 pr-2">
                  <div className="text-xs font-semibold text-[var(--fg)]">{t('gui.colorsEnable')}</div>
                  <div className="text-[11px] text-[var(--fg-muted)]">{t('gui.colorsEnableHint')}</div>
                </div>
                <Toggle
                  checked={colors.enabled}
                  onChange={(v) => updateColors({ enabled: v })}
                  label={t('gui.colorsEnable')}
                />
              </div>

              {/* Mode switch: 1 color auto-shades vs per-element */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-active={colors.mode === 'single'}
                  onClick={() => updateColors({ mode: 'single', enabled: true })}
                  className="chip flex items-center justify-center gap-1.5 !py-2 text-xs"
                >
                  <Wand2 className="h-3.5 w-3.5" /> {t('gui.colorsModeSingle')}
                </button>
                <button
                  type="button"
                  data-active={colors.mode === 'custom'}
                  onClick={() => updateColors({ mode: 'custom', enabled: true })}
                  className="chip flex items-center justify-center gap-1.5 !py-2 text-xs"
                >
                  <Palette className="h-3.5 w-3.5" /> {t('gui.colorsModeCustom')}
                </button>
              </div>

              {colors.mode === 'single' ? (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.seedColor')}</span>
                    <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 p-2">
                      <input
                        type="color"
                        value={colors.seedColor}
                        onChange={(e) => updateColors({ seedColor: e.target.value, enabled: true })}
                        aria-label={t('gui.seedColor')}
                        className="h-9 w-12 shrink-0 cursor-pointer rounded-lg border border-[var(--border)] bg-transparent p-0.5"
                      />
                      <input
                        type="text"
                        value={colors.seedColor}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (/^#[0-9a-f]{6}$/i.test(v.trim())) updateColors({ seedColor: v.trim(), enabled: true });
                        }}
                        className="input !py-1.5 font-mono text-xs uppercase"
                        placeholder="#b5ff65"
                      />
                    </div>
                  </div>

                  {/* Quick swatches */}
                  <div className="grid grid-cols-5 gap-1.5">
                    {QUICK_COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => updateColors({ seedColor: hex, enabled: true })}
                        aria-label={hex}
                        title={hex}
                        className={cn(
                          'h-7 rounded-lg border transition-transform hover:scale-105',
                          colors.seedColor.toLowerCase() === hex.toLowerCase()
                            ? 'border-white ring-2 ring-white/40'
                            : 'border-white/15',
                        )}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>

                  {/* Auto-generated shade strip */}
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-medium text-[var(--fg-muted)]">{t('gui.generatedShades')}</span>
                    <div className="grid h-7 grid-cols-5 overflow-hidden rounded-xl border border-[var(--border)]">
                      {[previewShades.bg, previewShades.sidebar, previewShades.surface, previewShades.border, previewShades.accent].map((c, idx) => (
                        <div key={idx} style={{ backgroundColor: c }} title={c} />
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      updateColors({
                        ...generateShadedColors(colors.seedColor),
                        mode: 'custom',
                        enabled: true,
                      })
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 px-3 py-2 text-xs font-medium hover:bg-[var(--surface-hover)]"
                  >
                    <Palette className="h-3.5 w-3.5" /> {t('gui.customizeShades')}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() =>
                      updateColors({
                        ...generateShadedColors(colors.accent),
                        seedColor: colors.accent,
                        enabled: true,
                      })
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 px-3 py-2 text-xs font-medium hover:bg-[var(--surface-hover)]"
                  >
                    <Wand2 className="h-3.5 w-3.5 accent-text" /> {t('gui.fillFromAccent')}
                  </button>

                  <div className="space-y-1.5">
                    {colorSlots.map(({ key, label }) => (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 px-2.5 py-1.5"
                      >
                        <span className="truncate text-xs font-medium text-[var(--fg)]">{label}</span>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-mono text-[11px] uppercase text-[var(--fg-muted)]">{colors[key]}</span>
                          <input
                            type="color"
                            value={colors[key]}
                            onChange={(e) => updateColors({ [key]: e.target.value, enabled: true })}
                            aria-label={label}
                            className="h-7 w-9 cursor-pointer rounded-md border border-[var(--border)] bg-transparent p-0.5"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-3">
        <button
          type="button"
          onClick={reset}
          disabled={!cfg.customized && !colors.enabled}
          className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
        >
          <RotateCcw className="h-3.5 w-3.5" /> {t('gui.reset')}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="btn-accent px-4 py-1.5 text-xs"
        >
          {t('gui.done')}
        </button>
      </div>
    </aside>
  );
}
