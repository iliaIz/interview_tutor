import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { useAuthStore } from '../../store/useAuthStore';
import { ProductionIncident } from '../../types/nextgen';
import { Search, ArrowRight, Terminal } from 'lucide-react';
import '../../services/navigation/arenasUrlAdapter';
import { computeAnchorSnapshot, useCatalogScrollAnchor } from '../../hooks/useCatalogScrollAnchor';
import { decodeNavigationQuery, resolveColdStartValue } from '../../services/catalogNavigationCodec';
import { urlNavigationCoordinator } from '../../services/urlNavigationSync';

const TRIAGE_CATALOG_KEY = 'triage';

export const IncidentTriageCatalog: React.FC = () => {
  const {
    openTriageIncident,
    setCatalogFilters,
    setCatalogSelectedId,
    setCatalogScrollAnchor,
    setSwrCache
  } = useAppStore();
  const currentUserId = useAuthStore((s) => s.currentUser?.id ?? '');
  const catalogSlice = useAppStore((s) => s.catalogStates[TRIAGE_CATALOG_KEY]);
  const swrEntry = useAppStore((s) => s.swrCaches[TRIAGE_CATALOG_KEY]);

  const hasWarmCache = Boolean(
    swrEntry &&
    Array.isArray(swrEntry.items) &&
    swrEntry.items.length > 0 &&
    (!currentUserId || swrEntry.userId === currentUserId)
  );
  const incidents: ProductionIncident[] = useMemo(
    () => (hasWarmCache ? (swrEntry!.items as ProductionIncident[]) : []),
    [hasWarmCache, swrEntry]
  );
  const [isFetching, setIsFetching] = useState<boolean>(() => !hasWarmCache);
  const loading = !hasWarmCache && isFetching;

  const searchQuery = (catalogSlice?.filters?.q as string) ?? '';
  const selectedSeverity = (catalogSlice?.filters?.sev as string) ?? 'all';
  const selectedLevel = (catalogSlice?.filters?.level as 'all' | 'L0' | 'L1' | 'L2') ?? 'all';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const snap = decodeNavigationQuery(window.location.search);
    if (!snap.triage) return;
    const curFilters = useAppStore.getState().catalogStates[TRIAGE_CATALOG_KEY]?.filters ?? {};
    const nextLevel = resolveColdStartValue(snap.triage.level, curFilters.level, 'all');
    const nextSev = resolveColdStartValue(snap.triage.sev, curFilters.sev, 'all');
    const nextQ = resolveColdStartValue(snap.triage.q, curFilters.q, '');
    if (
      nextLevel !== (curFilters.level ?? 'all') ||
      nextSev !== (curFilters.sev ?? 'all') ||
      nextQ !== (curFilters.q ?? '')
    ) {
      setCatalogFilters(TRIAGE_CATALOG_KEY, { level: nextLevel, sev: nextSev, q: nextQ });
    }
  }, [setCatalogFilters]);

  useEffect(() => {
    const warm = Boolean(
      useAppStore.getState().swrCaches[TRIAGE_CATALOG_KEY]?.items?.length &&
      (!currentUserId || useAppStore.getState().swrCaches[TRIAGE_CATALOG_KEY]?.userId === currentUserId)
    );
    if (!warm) setIsFetching(true);
    fetch('/api/triage/challenges', { credentials: 'include' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (Array.isArray(data)) {
          setSwrCache(TRIAGE_CATALOG_KEY, data, currentUserId);
        }
      })
      .catch((err) => {
        console.error('Failed to load triage incidents:', err);
      })
      .finally(() => {
        setIsFetching(false);
      });
  }, [currentUserId, setSwrCache]);

  const safeIncidents = useMemo(() => (Array.isArray(incidents) ? incidents : []), [incidents]);
  const filteredIncidents = useMemo(
    () =>
      safeIncidents.filter((inc) => {
        const matchesSev = selectedSeverity === 'all' || inc.severity === selectedSeverity;
        const matchesLevel = selectedLevel === 'all' || inc.level === selectedLevel;
        const matchesSearch =
          !searchQuery ||
          inc.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          inc.category.toLowerCase().includes(searchQuery.toLowerCase());
        return matchesSev && matchesLevel && matchesSearch;
      }),
    [safeIncidents, selectedSeverity, selectedLevel, searchQuery]
  );

  useCatalogScrollAnchor({
    catalogKey: TRIAGE_CATALOG_KEY,
    items: filteredIncidents
  });

  const setSelectedLevel = useCallback(
    (level: 'all' | 'L0' | 'L1' | 'L2') => {
      setCatalogFilters(TRIAGE_CATALOG_KEY, { level });
      urlNavigationCoordinator.syncToUrl('replace');
    },
    [setCatalogFilters]
  );

  const setSelectedSeverity = useCallback(
    (sev: string) => {
      setCatalogFilters(TRIAGE_CATALOG_KEY, { sev });
      urlNavigationCoordinator.syncToUrl('replace');
    },
    [setCatalogFilters]
  );

  const handleSearchChange = useCallback(
    (q: string) => {
      setCatalogFilters(TRIAGE_CATALOG_KEY, { q });
      urlNavigationCoordinator.scheduleReplaceSync(undefined, 250);
    },
    [setCatalogFilters]
  );

  const handleOpenIncident = useCallback(
    (incident: ProductionIncident) => {
      const anchor = computeAnchorSnapshot(filteredIncidents, incident.id, null);
      setCatalogScrollAnchor(TRIAGE_CATALOG_KEY, anchor);
      setCatalogSelectedId(TRIAGE_CATALOG_KEY, incident.id);
      openTriageIncident(incident);
    },
    [filteredIncidents, setCatalogScrollAnchor, setCatalogSelectedId, openTriageIncident]
  );


  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[500px] text-pastel-muted font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-mono">Загрузка симулятора триажа инцидентов...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-6 space-y-6 pb-20 font-sans">
      {/* Header Banner */}
      <div className="bg-white/95 border border-pastel-border/80 rounded-3xl p-5 sm:p-6 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-pastel-accentRose/10 rounded-full blur-3xl pointer-events-none" />
        
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                🧵 Production Forensics Lab
              </span>
              <span className="text-xs text-pastel-muted font-mono font-bold">
                {incidents.length} сценариев аварий JVM & HighLoad
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-pastel-text tracking-tight">
              Триаж Прод-Аварий: Дампы, Логи & RCA
            </h1>
            <p className="text-sm text-pastel-muted mt-1 max-w-2xl leading-relaxed">
              22 аутентичных расследования аварий: от базовых L0-примитивов взаимных блокировок и утечек до L1 методик RED/USE и L2 боевых постмортемов (Carrier Pinning, STW-паузы, Saga Deadlocks).
            </p>
          </div>
        </div>

        {/* Cognitive Ladder (L0 -> L1 -> L2) */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 p-1 bg-slate-100/90 rounded-2xl border border-slate-200/80 text-xs">
          <button
            type="button"
            onClick={() => setSelectedLevel('all')}
            className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer ${
              selectedLevel === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Все уровни ({incidents.length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedLevel('L0')}
            className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer flex items-center gap-1.5 ${
              selectedLevel === 'L0' ? 'bg-emerald-600 text-white shadow-xs' : 'text-emerald-800 hover:bg-emerald-100/60'
            }`}
          >
            <span>🧱 L0: Примитивы дампа</span>
            <span className="text-[10px] opacity-80">({incidents.filter(i => i.level === 'L0').length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedLevel('L1')}
            className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer flex items-center gap-1.5 ${
              selectedLevel === 'L1' ? 'bg-blue-600 text-white shadow-xs' : 'text-blue-800 hover:bg-blue-100/60'
            }`}
          >
            <span>📊 L1: Методики RED/USE</span>
            <span className="text-[10px] opacity-80">({incidents.filter(i => i.level === 'L1').length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedLevel('L2')}
            className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer flex items-center gap-1.5 ${
              selectedLevel === 'L2' ? 'bg-purple-600 text-white shadow-xs' : 'text-purple-800 hover:bg-purple-100/60'
            }`}
          >
            <span>🔥 L2: Боевые аварии</span>
            <span className="text-[10px] opacity-80">({incidents.filter(i => i.level === 'L2').length})</span>
          </button>
        </div>

        {/* Search & Filter Bar */}
        <div className="mt-4 pt-4 border-t border-pastel-border/60 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-pastel-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Поиск по аварии (например, Deadlock, Loom Pinning, HikariCP, GC, Kafka)..."
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="w-full bg-pastel-bg border border-pastel-border rounded-xl pl-10 pr-4 py-2 text-xs text-pastel-text placeholder-pastel-muted/50 focus:outline-none focus:border-amber-500 font-sans transition shadow-2xs"
            />
          </div>
        </div>
      </div>

      {/* Severity Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar touch-pan-x py-1">
        {['all', 'CRITICAL', 'HIGH', 'MEDIUM'].map(sev => (
          <button
            key={sev}
            onClick={() => setSelectedSeverity(sev)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 ${
              selectedSeverity === sev
                ? 'bg-white text-pastel-accentRose border border-pastel-accentRose/40 shadow-sm'
                : 'bg-white/70 text-pastel-muted hover:text-pastel-text border border-pastel-border'
            }`}
          >
            {sev === 'all' ? `Все критичности (${incidents.length})` : sev}
          </button>
        ))}
      </div>

      {/* Incidents Grid or Empty State */}
      {filteredIncidents.length === 0 ? (
        <div className="bg-white/95 border border-pastel-border/80 rounded-3xl p-12 text-center shadow-xs space-y-3 animate-fade-in">
          <Terminal className="w-10 h-10 text-pastel-muted mx-auto opacity-40" />
          <h3 className="text-base font-bold text-pastel-text">Инциденты не найдены</h3>
          <p className="text-xs text-pastel-muted max-w-sm mx-auto leading-relaxed">
            По вашему запросу «<strong className="text-pastel-text">{searchQuery || selectedSeverity}</strong>» не найдено сценариев расследования.
          </p>
          <div className="pt-2">
            <button
              onClick={() => {
                setCatalogFilters(TRIAGE_CATALOG_KEY, { q: '', sev: 'all', level: 'all' });
                urlNavigationCoordinator.syncToUrl('replace');
              }}
              className="px-4 py-2 rounded-xl bg-pastel-bg hover:bg-pastel-rose text-pastel-text hover:text-pastel-accentRoseText text-xs font-bold border border-pastel-border transition cursor-pointer"
            >
              Сбросить фильтры
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredIncidents.map((incident) => {
            const isCrit = incident.severity === 'CRITICAL';
            const isHigh = incident.severity === 'HIGH';

            return (
              <div
                key={incident.id}
                data-catalog-item-id={incident.id}
                onClick={() => handleOpenIncident(incident)}
                className="bg-white/95 border border-pastel-border/80 hover:border-pastel-accentRose/50 rounded-2xl p-5 shadow-2xs hover:shadow-md transition-all duration-200 cursor-pointer flex flex-col justify-between group relative overflow-hidden"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      {incident.level && (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                          incident.level === 'L0'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : incident.level === 'L1'
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-purple-50 text-purple-700 border-purple-200'
                        }`}>
                          {incident.level}
                        </span>
                      )}
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        isCrit 
                          ? 'bg-rose-50 text-rose-700 border-rose-200' 
                          : isHigh 
                          ? 'bg-amber-50 text-amber-700 border-amber-200' 
                          : 'bg-blue-50 text-blue-700 border-blue-200'
                      }`}>
                        {incident.severity}
                      </span>
                    </div>
                    
                    <span className="text-[10px] font-mono text-pastel-muted font-bold flex items-center gap-1">
                      <Terminal className="w-3 h-3 text-slate-500" />
                      <span>{incident.category}</span>
                    </span>
                  </div>

                  <div>
                    <h3 className="font-bold text-base text-pastel-text group-hover:text-pastel-accentRoseText transition-colors">
                      {incident.title}
                    </h3>
                    <p className="text-xs text-pastel-muted mt-1 line-clamp-2 leading-relaxed">
                      {incident.symptomsMarkdown}
                    </p>
                  </div>

                  {/* Subsystem & Environment Tags */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-purple-50 text-purple-700 border border-purple-200">
                      Триггер: {incident.keyMetricTrigger}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-pastel-bg text-pastel-muted border border-pastel-border">
                      {incident.category}
                    </span>
                  </div>
                </div>

                <div className="mt-5 pt-3 border-t border-pastel-border/60 flex items-center justify-between text-xs font-bold text-pastel-muted group-hover:text-pastel-accentRoseText transition-colors">
                  <span>Начать расследование аварии</span>
                  <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
