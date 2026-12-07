import React from 'react';
import {
  Sliders, Zap, Hand, Check, Play, Loader2, ArrowRight
} from 'lucide-react';
import { AVAILABLE_VOICES, GeminiVoiceName, UserGender } from '../../../types/interviewConfig';
import { TargetGrade } from '../../../types/personas';
import { useVoiceConfigStore } from '../../../store/useVoiceConfigStore';
import {
  VOICE_DEFAULTS,
  getLiveModelUiMeta,
  getVadPresetOptions
} from '../../../config/voiceDefaults';
import { resolveEffectiveLiveModel } from '../../../audio/voiceConfigResolver';

export interface GlobalAudioDrawerContentProps {
  turnMode: 'auto' | 'manual';
  voice: GeminiVoiceName;
  targetGrade: TargetGrade;
  alwaysShowPreflight: boolean;
  config: any;
  updateConfig: (cfg: any) => void;
  previewingVoice: GeminiVoiceName | null;
  onPlayPreview: (v: GeminiVoiceName) => Promise<void>;
  onOpenAdvanced: () => void;
}

export const GlobalAudioDrawerContent: React.FC<GlobalAudioDrawerContentProps> = ({
  turnMode,
  voice,
  targetGrade,
  alwaysShowPreflight,
  config,
  updateConfig,
  previewingVoice,
  onPlayPreview,
  onOpenAdvanced
}) => {
  const runtimeConfig = useVoiceConfigStore((s) => s.runtimeConfig);
  const explicitLiveModel = useVoiceConfigStore((s) => s.explicitLiveModel);
  const setExplicitLiveModel = useVoiceConfigStore((s) => s.setExplicitLiveModel);
  const supportedModels = runtimeConfig?.models?.supportedLiveModels?.length
    ? runtimeConfig.models.supportedLiveModels
    : [...VOICE_DEFAULTS.supportedLiveModels];
  const defaultRuntimeModel = runtimeConfig?.models?.defaultLiveModel || VOICE_DEFAULTS.liveModel;
  const activeLiveModel = resolveEffectiveLiveModel(config, runtimeConfig, undefined, explicitLiveModel);
  const vadPresets = getVadPresetOptions(runtimeConfig?.vad?.presetsMs);
  return (
    <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 max-w-[calc(100vw-1.5rem)] bg-white/95 backdrop-blur-xl border border-pastel-border/90 rounded-3xl p-4 sm:p-5 shadow-2xl z-50 font-sans space-y-4 animate-in fade-in zoom-in-95 duration-150 text-slate-800">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-pastel-border/60 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-xl bg-pastel-accentRose/20 text-pastel-accentRose flex items-center justify-center">
            <Sliders className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-800">Голосовой тракт и интервью</h4>
            <p className="text-[10px] text-slate-500">Глобальные параметры для всех разделов</p>
          </div>
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-pastel-bg text-pastel-muted border border-pastel-border">
          SOTA 2026
        </span>
      </div>

      {/* Turn Mode: Auto vs Manual */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-bold text-slate-700 flex items-center justify-between">
          <span>Режим общения</span>
          <span className="text-[10px] font-normal text-slate-500">
            {turnMode === 'auto' ? 'Живой диалог (VAD)' : 'Push-to-Talk'}
          </span>
        </label>
        <div className="grid grid-cols-2 gap-1.5 bg-pastel-bg/80 p-1 rounded-2xl border border-pastel-border">
          <button
            type="button"
            onClick={() => updateConfig({ turnMode: 'auto' })}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              turnMode === 'auto'
                ? 'bg-white text-emerald-700 shadow-xs border border-emerald-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-emerald-500" />
            <span>⚡ Авто-VAD</span>
          </button>

          <button
            type="button"
            onClick={() => updateConfig({ turnMode: 'manual' })}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              turnMode === 'manual'
                ? 'bg-white text-amber-800 shadow-xs border border-amber-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <Hand className="w-3.5 h-3.5 text-amber-600" />
            <span>✋ По очереди</span>
          </button>
        </div>
        <p className="text-[10px] text-slate-500 leading-tight">
          {turnMode === 'auto'
            ? 'ИИ слушает паузы в речи и отвечает мгновенно без нажатий кнопок.'
            : 'Вы сами нажимаете «Закончить ответ» — идеально для шумных мест.'}
        </p>

        <div className="pt-1.5 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Движок Live</span>
            <span className="text-[9px] text-slate-400 font-medium">
              {turnMode === 'auto' ? 'Auto-VAD' : 'Push-to-Talk'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 bg-pastel-bg/80 p-1 rounded-xl border border-pastel-border">
            {supportedModels.map((modelId) => {
              const meta = getLiveModelUiMeta(modelId, defaultRuntimeModel);
              const isSelected = activeLiveModel === modelId;
              return (
                <button
                  key={modelId}
                  type="button"
                  onClick={() => {
                    setExplicitLiveModel(true);
                    updateConfig({ liveModel: modelId });
                  }}
                  title={meta.description}
                  className={`flex items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer truncate ${
                    isSelected
                      ? 'bg-white text-purple-900 shadow-xs border border-purple-300 ring-1 ring-purple-300/40'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                  }`}
                >
                  <span className="truncate">{meta.icon} {meta.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {turnMode === 'auto' && (
          <div className="pt-1.5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Пауза Auto-VAD</span>
              <span className="text-[10px] font-bold text-pastel-accentViolet">
                {((config.vadPauseMs ?? VOICE_DEFAULTS.vadPauseMs) / 1000).toFixed(1)}с
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1 bg-pastel-bg/80 p-1 rounded-xl border border-pastel-border">
              {vadPresets.map((item) => {
                const isSelected = (config.vadPauseMs ?? VOICE_DEFAULTS.vadPauseMs) === item.ms;
                return (
                  <button
                    key={item.ms}
                    type="button"
                    onClick={() => updateConfig({ vadPauseMs: item.ms })}
                    title={item.desc}
                    className={`py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-white text-pastel-accentViolet shadow-xs border border-pastel-accentViolet/40'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                    }`}
                  >
                    {(item.ms / 1000).toFixed(1)}с
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Voice Selection */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-bold text-slate-700 flex items-center justify-between">
          <span>Голос ИИ ({voice})</span>
          <span className="text-[10px] font-normal text-slate-500">Gemini TTS / Live</span>
        </label>
        <div className="space-y-1 max-h-36 overflow-y-auto pr-1 no-scrollbar">
          {AVAILABLE_VOICES.map((v) => {
            const isSelected = voice === v.id;
            const isPreviewing = previewingVoice === v.id;

            return (
              <div
                key={v.id}
                onClick={() => updateConfig({ voice: v.id })}
                className={`flex items-center justify-between p-2 rounded-xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-pastel-accentRose/10 border-pastel-accentRose/40 text-slate-900 font-semibold'
                    : 'bg-white/60 hover:bg-white border-pastel-border/60 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    v.gender === 'Женский' ? 'bg-rose-100 text-rose-700' : 'bg-indigo-100 text-indigo-700'
                  }`}>
                    {v.name[0]}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold truncate">{v.name}</span>
                      <span className="text-[9px] px-1 py-0.2 rounded bg-slate-100 text-slate-500">
                        {v.gender}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 truncate">{v.style}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onPlayPreview(v.id);
                    }}
                    title="Прослушать голос"
                    className="p-1.5 rounded-lg hover:bg-pastel-rose text-pastel-accentRoseText transition cursor-pointer"
                  >
                    {isPreviewing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-pastel-accentRose" />
                    ) : (
                      <Play className="w-3.5 h-3.5 text-pastel-accentRose fill-pastel-accentRose/20" />
                    )}
                  </button>
                  {isSelected && (
                    <Check className="w-4 h-4 text-pastel-accentRose shrink-0 ml-0.5" />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Target Grade & Grammar Gender */}
      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-pastel-border/60">
        <div>
          <label className="text-[10px] font-bold text-slate-600 block mb-1">Грейд кандидата</label>
          <select
            value={targetGrade}
            onChange={(e) => updateConfig({ targetGrade: e.target.value as TargetGrade })}
            className="w-full text-xs font-bold px-2.5 py-1.5 rounded-xl bg-pastel-bg border border-pastel-border text-slate-800 focus:outline-none focus:border-pastel-accentRose cursor-pointer"
          >
            <option value="L4_MIDDLE">L4 Middle</option>
            <option value="L5_SENIOR">L5 Senior</option>
            <option value="L6_STAFF">L6 Staff / Lead</option>
          </select>
        </div>

        <div>
          <label className="text-[10px] font-bold text-slate-600 block mb-1">Обращение</label>
          <select
            value={config.userGender || 'female'}
            onChange={(e) => updateConfig({ userGender: e.target.value as UserGender })}
            className="w-full text-xs font-bold px-2.5 py-1.5 rounded-xl bg-pastel-bg border border-pastel-border text-slate-800 focus:outline-none focus:border-pastel-accentRose cursor-pointer"
          >
            <option value="female">👩 Женский (готова)</option>
            <option value="male">👨 Мужской (готов)</option>
            <option value="neutral">⚪ Нейтральный</option>
          </select>
        </div>
      </div>

      {/* Fast-Launch & Silent Recovery Toggles */}
      <div className="pt-2 border-t border-pastel-border/60 space-y-2.5">
        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={Boolean(config.announceStallRecovery)}
            onChange={(e) => updateConfig({ announceStallRecovery: e.target.checked })}
            className="mt-0.5 w-4 h-4 rounded text-pastel-accentRose focus:ring-pastel-accentRose border-slate-300 cursor-pointer"
          />
          <div className="text-[11px] leading-tight">
            <span className="font-bold text-slate-800 block">Озвучивать реконнект при подвисании</span>
            <span className="text-[10px] text-slate-500">
              {config.announceStallRecovery
                ? 'ИИ скажет «Прости, связь на секунду подвисла — повтори мысль».'
                : 'Тихий бесшовный реконнект (по умолчанию): связь восстанавливается без пауз и реплик.'}
            </span>
          </div>
        </label>

        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={alwaysShowPreflight}
            onChange={(e) => updateConfig({ alwaysShowPreflight: e.target.checked })}
            className="mt-0.5 w-4 h-4 rounded text-pastel-accentRose focus:ring-pastel-accentRose border-slate-300 cursor-pointer"
          />
          <div className="text-[11px] leading-tight">
            <span className="font-bold text-slate-800 block">Показывать предстартовое подтверждение</span>
            <span className="text-[10px] text-slate-500">
              {alwaysShowPreflight
                ? 'Перед диалогом будет открываться окно подтверждения темы и микрофона.'
                : 'Быстрый запуск в 1 клик с текущими настройками (режим виден на карточке).'}
            </span>
          </div>
        </label>
      </div>

      {/* Advanced Settings Jump Button */}
      <div className="pt-2.5 border-t border-pastel-border/60">
        <button
          type="button"
          onClick={onOpenAdvanced}
          className="w-full py-2.5 px-3.5 rounded-2xl bg-gradient-to-r from-pastel-rose/80 via-white to-pastel-lavender/80 hover:from-pastel-accentRose/20 hover:to-pastel-accentViolet/20 border border-pastel-accentViolet/30 text-pastel-accentViolet text-xs font-bold transition-all flex items-center justify-between cursor-pointer shadow-2xs group active:scale-98"
        >
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-pastel-accentViolet/10 flex items-center justify-center text-pastel-accentViolet group-hover:rotate-45 transition-transform duration-300">
              <Sliders className="w-3.5 h-3.5" />
            </div>
            <span>Дополнительно: Профили и стратегия</span>
          </div>
          <ArrowRight className="w-3.5 h-3.5 text-pastel-accentRose group-hover:translate-x-0.5 transition-transform" />
        </button>
      </div>
    </div>
  );
};
