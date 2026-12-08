import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, CalendarDays, Check, CheckCircle2,
  Clock3, Eye, Loader2, MapPin, Minus, Plus, Search, ShieldCheck,
  PanelRightClose, PanelRightOpen, ShoppingBag, Sparkles, Users, Utensils, UtensilsCrossed, X,
} from 'lucide-react';
import Alert from '../components/Alert';
import Modal from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { dishesApi } from '../api/dishes';
import { recommendationsApi } from '../api/recommendations';
import { reservationsApi } from '../api/reservations';
import { settingsApi } from '../api/settings';
import { usersApi } from '../api/users';
import { getErrorMessage } from '../api/client';
import { useCustomerTranslation } from '../i18n/useCustomerTranslation';
import { formatCurrency, formatDate } from '../i18n/formatters';
import { getSmallestAdequateTables } from '../utils/tableCapacity';
import './ReservationPage.css';

const TABLE_SLOTS = [
  { x: 24, y: 27 }, { x: 36, y: 27 }, { x: 50, y: 27 }, { x: 64, y: 27 }, { x: 78, y: 27 },
  { x: 21, y: 56 }, { x: 39, y: 56 }, { x: 57, y: 56 }, { x: 76, y: 56 },
  { x: 30, y: 75 }, { x: 49, y: 75 }, { x: 69, y: 75 },
];
const RESERVATION_MINUTES = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'));
const STATUS_TRANSLATION_KEY = {
  trong: 'available',
  giu_tam: 'held',
  da_dat: 'booked',
  co_khach: 'occupied',
};
const STATUS_CLASS = {
  trong: 'available',
  giu_tam: 'held',
  da_dat: 'booked',
  co_khach: 'occupied',
};

function getLocalDateString(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function getMinimumReservationDate(now, closeTime) {
  const closingTime = new Date(now);
  const [closingHour, closingMinute] = closeTime.split(':').map(Number);
  closingTime.setHours(closingHour, closingMinute, 0, 0);
  if (now < closingTime) return getLocalDateString(now);

  const nextOpenDate = new Date(now);
  nextOpenDate.setDate(nextOpenDate.getDate() + 1);
  return getLocalDateString(nextOpenDate);
}

function getEarliestReservationTime(now) {
  const earliest = new Date(now);
  earliest.setSeconds(0, 0);
  earliest.setMinutes(earliest.getMinutes() + 1);
  return `${String(earliest.getHours()).padStart(2, '0')}:${String(earliest.getMinutes()).padStart(2, '0')}`;
}

function isReservationDateTimeFuture(date, time, now, openTime, closeTime) {
  if (!date || !time || !isWithinReservationHours(time, openTime, closeTime)) return false;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const requestedAt = new Date(year, month - 1, day, hour, minute);
  return requestedAt.getFullYear() === year
    && requestedAt.getMonth() === month - 1
    && requestedAt.getDate() === day
    && requestedAt > now;
}

function countdownText(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function normalizeDishSearch(value) {
  return String(value || '')
    .toLocaleLowerCase('vi')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function isWithinReservationHours(time, openTime, closeTime) {
  return time >= openTime && time <= closeTime;
}

function getReservationHours(openTime, closeTime) {
  const firstHour = Number(openTime.slice(0, 2));
  const lastHour = Number(closeTime.slice(0, 2));
  return Array.from({ length: lastHour - firstHour + 1 }, (_, index) =>
    String(index + firstHour).padStart(2, '0')
  );
}

function tableName(table) {
  return table.table_number || `#${table.id}`;
}

function tableIdsKey(tables) {
  return tables.map((table) => String(table.id)).sort().join('|');
}

function getTablePositions(tables) {
  const sorted = [...tables].sort((first, second) =>
    String(tableName(first)).localeCompare(String(tableName(second)), 'vi', { numeric: true })
  );
  const columns = Math.ceil(Math.sqrt(sorted.length * 1.45));
  const rows = Math.ceil(sorted.length / Math.max(columns, 1));
  return new Map(sorted.map((table, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const fallback = sorted.length <= TABLE_SLOTS.length
      ? TABLE_SLOTS[index]
      : {
        x: columns === 1 ? 50 : 24 + (column * 54) / (columns - 1),
        y: rows === 1 ? 52 : 26 + (row * 49) / (rows - 1),
      };
    const rawX = Number(table.position_x ?? table.layout_x ?? table.x);
    const rawY = Number(table.position_y ?? table.layout_y ?? table.y);
    const hasCoordinates = Number.isFinite(rawX) && Number.isFinite(rawY);
    const normalizeCoordinate = (coordinate, minimum, maximum) =>
      Math.min(maximum, Math.max(minimum, coordinate <= 1 ? coordinate * 100 : coordinate));
    return [
      String(table.id),
      hasCoordinates
        ? { x: normalizeCoordinate(rawX, 8, 92), y: normalizeCoordinate(rawY, 12, 88) }
        : fallback,
    ];
  }));
}

function connectedByPosition(tables, positions) {
  if (tables.length < 2) return false;
  const remaining = new Set(tables.slice(1).map((table) => String(table.id)));
  const reached = new Set([String(tables[0].id)]);
  let changed = true;

  while (changed) {
    changed = false;
    tables.forEach((table) => {
      const id = String(table.id);
      if (!reached.has(id)) return;
      [...remaining].forEach((candidateId) => {
        const candidate = tables.find((item) => String(item.id) === candidateId);
        const firstPosition = positions.get(id);
        const secondPosition = positions.get(candidateId);
        if (
          candidate &&
          Math.hypot(firstPosition.x - secondPosition.x, firstPosition.y - secondPosition.y) <= 21
        ) {
          reached.add(candidateId);
          remaining.delete(candidateId);
          changed = true;
        }
      });
    });
  }
  return remaining.size === 0;
}

function findAdjacentGroups(openTables, targetCapacity, positions) {
  const byId = new Map(openTables.map((table) => [String(table.id), table]));
  const neighbors = new Map(openTables.map((table) => [String(table.id), []]));

  openTables.forEach((table, index) => {
    const first = positions.get(String(table.id));
    openTables.slice(index + 1).forEach((other) => {
      const second = positions.get(String(other.id));
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      if (distance <= 21) {
        neighbors.get(String(table.id)).push(String(other.id));
        neighbors.get(String(other.id)).push(String(table.id));
      }
    });
  });

  const found = new Map();
  function walk(group, capacity, frontier) {
    if (group.length > 1 && capacity >= targetCapacity) {
      const ids = group.map((table) => String(table.id));
      const key = ids.slice().sort().join('|');
      if (!found.has(key)) found.set(key, { tables: group, total_capacity: capacity, is_combined: true });
      return;
    }
    if (group.length >= 4) return;

    frontier.forEach((id) => {
      if (group.some((table) => String(table.id) === id)) return;
      const nextTable = byId.get(id);
      if (!nextTable) return;
      const nextFrontier = new Set(frontier);
      neighbors.get(id).forEach((neighborId) => nextFrontier.add(neighborId));
      walk([...group, nextTable], capacity + Number(nextTable.capacity), nextFrontier);
    });
  }

  openTables.forEach((table) => {
    walk([table], Number(table.capacity), new Set(neighbors.get(String(table.id))));
  });

  return [...found.values()]
    .sort((first, second) =>
      first.tables.length - second.tables.length ||
      first.total_capacity - second.total_capacity
    )
    .slice(0, 3);
}

function FloorTable({ table, position, highlighted, selected, dimmed, disabled, onSelect, preview, t }) {
  const capacity = Math.max(1, Number(table.capacity) || 1);
  const shape = capacity <= 2 ? 'round' : capacity >= 6 ? 'long' : 'square';
  const hasSideSeats = shape === 'long';
  const remainingSeats = hasSideSeats ? capacity - 2 : capacity;
  const topSeats = shape === 'round' ? 1 : Math.min(5, Math.ceil(remainingSeats / 2));
  const bottomSeats = shape === 'round' ? 1 : Math.min(5, Math.floor(remainingSeats / 2));
  const status = preview ? 'available' : STATUS_CLASS[table.status] || 'available';
  const statusKey = STATUS_TRANSLATION_KEY[table.status] || 'available';
  const label = t(`reservation.floor.${statusKey}`);

  return (
    <button
      type="button"
      disabled={disabled}
      className={`floor-table shape-${shape} ${status}${highlighted ? ' is-highlighted' : ''}${selected ? ' is-selected' : ''}${dimmed ? ' is-dimmed' : ''}`}
      style={{ left: `${position.x}%`, top: `${position.y}%` }}
      onClick={() => onSelect(table)}
      aria-label={preview
        ? t('reservation.floor.tableLabel', { name: tableName(table), count: capacity })
        : t('reservation.floor.tableLabelWithStatus', { name: tableName(table), count: capacity, status: label })}
      aria-pressed={selected}
      title={preview
        ? t('reservation.floor.tableTitle', { name: tableName(table), count: capacity })
        : t('reservation.floor.tableTitleWithStatus', { name: tableName(table), count: capacity, status: label })}
    >
      <span className="seat-row seat-top" aria-hidden="true">
        {Array.from({ length: topSeats }, (_, index) => <i key={index} />)}
      </span>
      <span className="table-middle-wrap">
        {hasSideSeats && <span className="seat-side seat-left" aria-hidden="true"><i /></span>}
        <span className={`floor-tabletop ${shape}`}>
          <span className="table-centerpiece" aria-hidden="true" />
          <span className="table-header">
            <strong>{tableName(table)}</strong>
            {!preview && <span className="status-indicator" />}
          </span>
          <small>
            <Users size={11} strokeWidth={2.2} />
            <span>{t('reservation.floor.seats', { count: capacity })}</span>
          </small>
        </span>
        {hasSideSeats && <span className="seat-side seat-right" aria-hidden="true"><i /></span>}
      </span>
      <span className="seat-row seat-bottom" aria-hidden="true">
        {Array.from({ length: bottomSeats }, (_, index) => <i key={index} />)}
      </span>
      {!preview && <span className="floor-table-status">{label}</span>}
    </button>
  );
}

export function RestaurantFloor({
  tables, matches, selectedTables, searched, loading, error, panelVisible, onTogglePanel, onSelect,
  showPanelToggle = true, interactive = false, preview = false, isCustomerFacing = false,
}) {
  const { t } = useCustomerTranslation(isCustomerFacing);
  const positions = useMemo(() => getTablePositions(tables), [tables]);
  const highlightedIds = new Set(matches.flatMap((option) => option.tables.map((table) => String(table.id))));
  const selectedIds = new Set(selectedTables.map((table) => String(table.id)));

  return (
    <section className="reservation-map-card">
      <div className="reservation-map-heading">
        <div className="reservation-map-title">
          <span className="reservation-map-icon"><Eye size={18} /></span>
          <div>
            <h2>{t('reservation.floor.mapTitle')}</h2>
            <p>{t(preview ? 'reservation.floor.previewSubtitle' : 'reservation.floor.liveSubtitle')}</p>
          </div>
        </div>
        <div className="reservation-map-heading-actions">
          {!preview && <span className="reservation-map-live"><i /> {t('reservation.floor.liveUpdate')}</span>}
          {showPanelToggle && (
            <button type="button" className="reservation-panel-toggle" onClick={onTogglePanel}>
              {panelVisible ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
              {t(panelVisible ? 'reservation.floor.hideSearch' : 'reservation.floor.showSearch')}
            </button>
          )}
        </div>
      </div>

      <div className="floor-viewport">
       <div className="floor-scroll">
        <svg className="floor-architecture" viewBox="0 0 1000 680" role="img" aria-label={t('reservation.floor.floorPlan')}>
          <defs>
            <pattern id="modern-dots" width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1" fill="#cbd5e1" opacity="0.6" />
            </pattern>
            <linearGradient id="glass-glow" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.09" />
              <stop offset="100%" stopColor="#f8fafc" stopOpacity="0" />
            </linearGradient>
            <filter id="arch-shadow" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="6" stdDeviation="8" floodColor="#0f172a" floodOpacity="0.07" />
            </filter>
            <marker id="walk-arrow" markerWidth="8" markerHeight="8" refX="5" refY="4" orient="auto">
              <path d="M0,0 L0,8 L7,4 z" fill="#94a3b8" />
            </marker>
          </defs>
          <rect x="0" y="0" width="1000" height="680" rx="20" fill="#f1f5f9" />
          <rect x="24" y="24" width="952" height="632" rx="18" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="2" />
          <rect x="34" y="34" width="932" height="612" rx="14" fill="url(#modern-dots)" />
          <rect x="180" y="34" width="730" height="125" fill="url(#glass-glow)" />

          <rect x="180" y="18" width="730" height="9" rx="4.5" fill="#0ea5e9" opacity="0.75" />
          {[255, 365, 475, 585, 695, 805].map((x) => (
            <rect key={x} x={x - 1.5} y="16" width="3" height="13" rx="1.5" fill="#0f172a" />
          ))}
          <text x="545" y="48" className="arch-label-muted" textAnchor="middle">{t('reservation.floor.glassWindows')}</text>

          <g className="arch-counter" filter="url(#arch-shadow)">
            <rect x="48" y="98" width="96" height="170" rx="14" />
            <rect x="56" y="106" width="80" height="154" rx="10" />
            <rect x="66" y="118" width="28" height="18" rx="4" className="arch-pos-screen" />
            <circle cx="114" cy="127" r="7" className="arch-pos-indicator" />
            <line x1="66" y1="152" x2="124" y2="152" className="arch-counter-detail" />
            <text x="96" y="188" className="arch-counter-title" textAnchor="middle">{t('reservation.floor.counter')}</text>
            <text x="96" y="205" className="arch-counter-sub" textAnchor="middle">{t('reservation.floor.cashier')}</text>
          </g>

          <g className="arch-lounge" filter="url(#arch-shadow)">
            <rect x="48" y="425" width="96" height="52" rx="12" />
            <rect x="54" y="431" width="84" height="13" rx="6" />
            <text x="96" y="494" className="arch-label-muted" textAnchor="middle">{t('reservation.floor.waitingArea')}</text>
          </g>
          <text x="158" y="370" className="arch-aisle-label" transform="rotate(-90 158 370)" textAnchor="middle">{t('reservation.floor.mainWalkway')}</text>

          <g className="arch-restroom" filter="url(#arch-shadow)">
            <rect x="854" y="495" width="7" height="145" rx="3.5" className="arch-partition" />
            <rect x="872" y="515" width="84" height="122" rx="12" className="arch-restroom-room" />
            <text x="914" y="568" className="arch-wc-title" textAnchor="middle">{t('reservation.floor.restroomAbbreviation')}</text>
            <text x="914" y="584" className="arch-wc-sub" textAnchor="middle">{t('reservation.floor.restroom')}</text>
            <line x1="894" y1="596" x2="934" y2="596" className="arch-wc-detail" />
          </g>
          <path d="M845 488H895V512" className="arch-wc-walkway" />

          <g className="arch-entrance">
            <line x1="435" y1="656" x2="565" y2="656" />
            <path d="M445 656A55 55 0 0 1 500 601" />
            <path d="M555 656A55 55 0 0 0 500 601" />
            <rect x="444" y="644" width="112" height="22" rx="11" />
            <text x="500" y="658" className="arch-entrance-text" textAnchor="middle">{t('reservation.floor.entrance')}</text>
          </g>
        </svg>

        {loading ? (
          <div className="floor-state"><Loader2 size={22} className="animate-spin" />{t('reservation.floor.loading')}</div>
        ) : error ? (
          <div className="floor-state floor-error"><p>{error}</p></div>
        ) : tables.length === 0 ? (
          <div className="floor-state">{t('reservation.floor.noTables')}</div>
        ) : tables.map((table, index) => {
          const position = positions.get(String(table.id));
          if (!position) return null;
          const statusAvailable = table.status === 'trong';
          const highlighted = highlightedIds.has(String(table.id));
          return (
            <FloorTable
              key={table.id}
              table={table}
              position={{ ...position, index }}
              highlighted={highlighted}
              selected={selectedIds.has(String(table.id))}
              dimmed={searched && statusAvailable && !highlighted}
              disabled={preview || (!interactive && !statusAvailable)}
              onSelect={onSelect}
              preview={preview}
              t={t}
            />
          );
        })}
       </div>
      </div>

      <div className="reservation-map-legend">
        {preview ? (
          <span className="map-tip">{t('reservation.floor.previewTip')}</span>
        ) : (
          <>
            <span><i className="legend-free" /> {t('reservation.floor.available')}</span>
            <span><i className="legend-booked" /> {t('reservation.floor.booked')}</span>
            <span><i className="legend-held" /> {t('reservation.floor.held')}</span>
            <span><i className="legend-occupied" /> {t('reservation.floor.occupied')}</span>
            <span><i className="legend-selected" /> {t('reservation.floor.selected')}</span>
            <span className="map-tip">{t('reservation.floor.legendTip')}</span>
          </>
        )}
      </div>
    </section>
  );
}

export default function ReservationPage({ embedded = false, tables = [], loading = false, tablesError = '' }) {
  const { user } = useAuth();
  const { t, locale } = useCustomerTranslation();
  const [form, setForm] = useState({
    party_size: '',
    reservation_date: '',
    reservation_time: '18:30',
    phone: user?.phone || '',
  });
  const [suggestions, setSuggestions] = useState([]);
  const [selectedSuggestion, setSelectedSuggestion] = useState(null);
  const [searching, setSearching] = useState(false);
  const [holding, setHolding] = useState(false);
  const [hold, setHold] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const [depositQr, setDepositQr] = useState(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [dishes, setDishes] = useState([]);
  const [dishSelections, setDishSelections] = useState({});
  const [dishesLoading, setDishesLoading] = useState(true);
  const [dishesError, setDishesError] = useState('');
  const [selectedDishCategory, setSelectedDishCategory] = useState('');
  const [preferenceRecommendations, setPreferenceRecommendations] = useState([]);
  const [popularDishRecommendations, setPopularDishRecommendations] = useState([]);
  const [complementaryDishRecommendations, setComplementaryDishRecommendations] = useState([]);
  const [dishRecommendationsLoading, setDishRecommendationsLoading] = useState(false);
  const [dishRecommendationsError, setDishRecommendationsError] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [profilePhone, setProfilePhone] = useState(user?.phone || '');
  const [profilePhoneError, setProfilePhoneError] = useState('');
  const [panelVisible, setPanelVisible] = useState(true);
  const [showDishMenu, setShowDishMenu] = useState(false);
  const [dishSearch, setDishSearch] = useState('');
  const [reservationRules, setReservationRules] = useState({
    reservation_open_time: '07:00',
    reservation_close_time: '21:00',
    reservation_hold_minutes: 15,
  });
  const expiryRef = useRef(null);
  const dishPickerRef = useRef(null);
  const today = getLocalDateString(now);
  const openTime = reservationRules.reservation_open_time;
  const closeTime = reservationRules.reservation_close_time;
  const minimumReservationDate = getMinimumReservationDate(now, closeTime);
  const earliestReservationTime = getEarliestReservationTime(now);

  useEffect(() => {
    let active = true;
    settingsApi.getReservationRules()
      .then((response) => {
        if (active) setReservationRules(response.data);
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError));
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const intervalId = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (form.reservation_date && form.reservation_date < minimumReservationDate) {
      setForm((current) => ({
        ...current,
        reservation_date: minimumReservationDate,
        reservation_time: openTime,
      }));
      setSuggestions([]);
      setSelectedSuggestion(null);
      setError(t('reservation.expiredReservationDate'));
      return;
    }

    if (!form.reservation_date) return;
    const earliestToday = earliestReservationTime > openTime ? earliestReservationTime : openTime;
    if (form.reservation_date === today && earliestToday > closeTime) {
      setForm((current) => ({
        ...current,
        reservation_date: minimumReservationDate,
        reservation_time: openTime,
      }));
      setSuggestions([]);
      setSelectedSuggestion(null);
      return;
    }

    const minimumTime = form.reservation_date === today ? earliestToday : openTime;
    if (!isWithinReservationHours(form.reservation_time, openTime, closeTime)
      || form.reservation_time < minimumTime) {
      setForm((current) => ({ ...current, reservation_time: minimumTime }));
      setSuggestions([]);
      setSelectedSuggestion(null);
    }
  }, [form.reservation_date, form.reservation_time, minimumReservationDate, today, earliestReservationTime, openTime, closeTime]);

  useEffect(() => {
    let active = true;
    usersApi.getProfile()
      .then((res) => {
        if (!active) return;
        const phone = res.data.user?.phone || '';
        setProfilePhone(phone);
        setProfilePhoneError('');
        setForm((current) => current.phone === (user?.phone || '')
          ? { ...current, phone }
          : current);
      })
      .catch((err) => {
        if (active) setProfilePhoneError(getErrorMessage(err));
      });
    return () => { active = false; };
  }, [user?.phone]);

  useEffect(() => {
    let active = true;
    dishesApi.list({ available_only: true })
      .then((res) => {
        if (active) setDishes(res.data.dishes || []);
      })
      .catch((err) => {
        if (active) setDishesError(getErrorMessage(err));
      })
      .finally(() => {
        if (active) setDishesLoading(false);
      });
    return () => { active = false; };
  }, []);

  const selectedDishIds = useMemo(
    () => Object.keys(dishSelections).map(Number).sort((left, right) => left - right),
    [dishSelections]
  );
  const selectedDishIdsKey = selectedDishIds.join(',');
  const dishesById = useMemo(
    () => new Map(dishes.map((dish) => [Number(dish.id), dish])),
    [dishes]
  );

  useEffect(() => {
    if (!showDishMenu || !selectedDishIdsKey) return;
    dishPickerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [selectedDishIdsKey, showDishMenu]);

  useEffect(() => {
    if (!showDishMenu || dishesLoading || dishes.length === 0) return undefined;
    let active = true;
    setDishRecommendationsLoading(true);
    setDishRecommendationsError('');
    setPreferenceRecommendations([]);
    setPopularDishRecommendations([]);
    setComplementaryDishRecommendations([]);
    const timerId = setTimeout(async () => {
      const toVisibleRecommendations = (rows, fallbackModel) => rows
        .map((row) => {
          const dishId = Number(row.dish_id);
          const dish = dishesById.get(dishId);
          if (!dish || normalizeDishSearch(dish.category) === normalizeDishSearch('Nước')) {
            return null;
          }
          return {
            ...dish,
            ...row,
            dish_id: dishId,
            model_name: row.model_name || fallbackModel,
          };
        })
        .filter(Boolean);

      try {
        if (selectedDishIds.length > 0) {
          const response = await recommendationsApi.forDishes(selectedDishIds, { limit: 8 });
          if (!Array.isArray(response.data?.recommendations)) {
            throw new Error(t('recommendations.invalidData'));
          }
          if (active) {
            setComplementaryDishRecommendations(
              toVisibleRecommendations(response.data.recommendations, 'item_knn').slice(0, 3)
            );
            setPreferenceRecommendations([]);
            setPopularDishRecommendations([]);
          }
          return;
        }

        const requestTasks = user?.role === 'customer'
          ? [
            recommendationsApi.mine({ model: 'content_based', limit: 8 }),
            recommendationsApi.list({ model: 'popularity', limit: 12 }),
          ]
          : [recommendationsApi.list({ model: 'popularity', limit: 12 })];
        const settledResponses = await Promise.allSettled(requestTasks);
        const errors = [];
        const readRecommendations = (result, requestedModel) => {
          if (result.status === 'rejected') {
            errors.push(getErrorMessage(result.reason));
            return { model: requestedModel, recommendations: [] };
          }
          if (!Array.isArray(result.value.data?.recommendations)) {
            errors.push(t('recommendations.invalidData'));
            return { model: requestedModel, recommendations: [] };
          }
          return {
            model: result.value.data.model || requestedModel,
            recommendations: result.value.data.recommendations,
          };
        };
        const preferenceResponse = user?.role === 'customer'
          ? readRecommendations(settledResponses[0], 'content_based')
          : null;
        const popularResponse = readRecommendations(
          settledResponses[user?.role === 'customer' ? 1 : 0],
          'popularity'
        );
        const preferenceRows = preferenceResponse?.model === 'content_based'
          ? preferenceResponse.recommendations
          : [];
        const fallbackPopularRows = preferenceResponse?.model === 'popularity'
          ? preferenceResponse.recommendations
          : [];
        const popularRows = [
          ...fallbackPopularRows,
          ...popularResponse.recommendations,
        ];
        const preferred = toVisibleRecommendations(preferenceRows, 'content_based');
        const preferredIds = new Set(preferred.map((dish) => dish.dish_id));
        const popular = toVisibleRecommendations(popularRows, 'popularity')
          .filter((dish) => !preferredIds.has(dish.dish_id));
        const uniquePopular = [...new Map(
          popular.map((dish) => [dish.dish_id, dish])
        ).values()];
        if (active) {
          setPreferenceRecommendations(preferred.slice(0, 3));
          setPopularDishRecommendations(uniquePopular.slice(0, 3));
          setComplementaryDishRecommendations([]);
          setDishRecommendationsError(errors.join(' '));
        }
      } catch (requestError) {
        if (active) setDishRecommendationsError(getErrorMessage(requestError));
      } finally {
        if (active) setDishRecommendationsLoading(false);
      }
    }, 250);

    return () => {
      active = false;
      clearTimeout(timerId);
    };
  }, [
    dishes,
    dishesById,
    dishesLoading,
    selectedDishIdsKey,
    showDishMenu,
    t,
    user?.role,
    user?.id,
  ]);

  useEffect(() => {
    if (!hold) return undefined;
    expiryRef.current = Date.now() + hold.hold_minutes * 60 * 1000;
    const tick = () => setRemainingSeconds(Math.max(0, Math.round((expiryRef.current - Date.now()) / 1000)));
    tick();
    const intervalId = setInterval(tick, 1000);
    return () => clearInterval(intervalId);
  }, [hold]);

  useEffect(() => {
    if (!hold) return undefined;
    let active = true;
    setQrLoading(true);
    reservationsApi.getDepositQr(hold.reservation_id)
      .then((res) => { if (active) setDepositQr(res.data); })
      .catch((err) => { if (active) setError(getErrorMessage(err)); })
      .finally(() => { if (active) setQrLoading(false); });
    return () => { active = false; };
  }, [hold]);

  useEffect(() => {
    if (!hold || confirmed) return undefined;
    const checkReservationStatus = async () => {
      if (expiryRef.current && Date.now() >= expiryRef.current) return;
      try {
        const res = await reservationsApi.getById(hold.reservation_id);
        if (['da_dat', 'hoan_thanh'].includes(res.data.reservation.status)) setConfirmed(true);
      } catch {
        // Polling errors are transient; the user can still complete the deposit flow.
      }
    };
    const intervalId = setInterval(checkReservationStatus, 5000);
    checkReservationStatus();
    return () => clearInterval(intervalId);
  }, [hold, confirmed]);

  const selectedDishCount = Object.values(dishSelections).reduce((sum, item) => sum + item.quantity, 0);
  const selectedDishTotal = dishes.reduce((sum, dish) => {
    const selection = dishSelections[dish.id];
    return sum + (selection ? Number(dish.price) * selection.quantity : 0);
  }, 0);
  const dishCategories = useMemo(
    () => [...new Set(dishes.map((dish) => dish.category || t('reservation.uncategorizedCategory')))]
      .sort((left, right) => left.localeCompare(right, locale)),
    [dishes, locale, t]
  );
  const filteredDishes = useMemo(() => {
    const query = normalizeDishSearch(dishSearch);
    return dishes.filter((dish) => {
      const category = dish.category || t('reservation.uncategorizedCategory');
      return (!selectedDishCategory || category === selectedDishCategory)
        && (!query || normalizeDishSearch(
          `${dish.name} ${category} ${dish.description || ''}`
        ).includes(query));
    });
  }, [dishSearch, dishes, selectedDishCategory, t]);
  const orderedDishes = useMemo(
    () => [...filteredDishes].sort((first, second) => (
      Number(Boolean(dishSelections[second.id])) - Number(Boolean(dishSelections[first.id]))
    )),
    [dishSelections, filteredDishes]
  );
  const recommendationGroups = selectedDishIds.length > 0
    ? [{
      key: 'complementary',
      title: t('reservation.complementaryDishSuggestions'),
      dishes: complementaryDishRecommendations,
    }]
    : [
      {
        key: 'preference',
        title: t('reservation.preferenceDishSuggestions'),
        dishes: preferenceRecommendations,
      },
      {
        key: 'popular',
        title: t('reservation.popularDishSuggestions'),
        dishes: popularDishRecommendations,
      },
    ].filter((group) => group.dishes.length > 0);
  const searched = suggestions.length > 0 || Boolean(form.party_size && error && !hold);
  const [reservationHour, reservationMinute] = form.reservation_time.split(':');
  const sameDayReservation = form.reservation_date === today;
  const availableHours = getReservationHours(openTime, closeTime).filter((hour) => {
    const lastSelectableTime = hour === closeTime.slice(0, 2) ? closeTime : `${hour}:59`;
    return !sameDayReservation || lastSelectableTime >= earliestReservationTime;
  });
  const firstMinute = reservationHour === openTime.slice(0, 2) ? Number(openTime.slice(3, 5)) : 0;
  const lastMinute = reservationHour === closeTime.slice(0, 2) ? Number(closeTime.slice(3, 5)) : 59;
  const availableMinutes = RESERVATION_MINUTES.filter((minute) => {
    const selectedTime = `${reservationHour}:${minute}`;
    return Number(minute) >= firstMinute
      && Number(minute) <= lastMinute
      && (!sameDayReservation || selectedTime >= earliestReservationTime);
  });
  const reservationDateUnavailable = Boolean(
    form.reservation_date && form.reservation_date < minimumReservationDate
  );
  const reservationTimeUnavailable = sameDayReservation
    && !isReservationDateTimeFuture(form.reservation_date, form.reservation_time, now, openTime, closeTime);
  const bookingDateTimeUnavailable = reservationDateUnavailable || reservationTimeUnavailable;

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    if (field === 'phone') setProfilePhoneError('');
  }

  function updateReservationTime(hour, minute) {
    const earliestMinute = hour === openTime.slice(0, 2) ? Number(openTime.slice(3, 5)) : 0;
    const latestMinute = hour === closeTime.slice(0, 2) ? Number(closeTime.slice(3, 5)) : 59;
    const selectedMinute = Math.min(latestMinute, Math.max(earliestMinute, Number(minute)));
    updateForm('reservation_time', `${hour}:${String(selectedMinute).padStart(2, '0')}`);
    setError('');
  }

  function toggleDish(dishId) {
    setDishSelections((current) => {
      const next = { ...current };
      if (next[dishId]) delete next[dishId];
      else next[dishId] = { quantity: 1, note: '' };
      return next;
    });
  }

  function updateDish(dishId, field, value) {
    setDishSelections((current) => ({
      ...current,
      [dishId]: {
        ...current[dishId],
        [field]: field === 'quantity' ? Math.max(1, Number(value) || 1) : value,
      },
    }));
  }

  function selectOption(option) {
    setSelectedSuggestion(option);
  }

  function selectTable(table) {
    if (table.status !== 'trong') return;
    const partySize = Number(form.party_size);
    if (!partySize) {
      setError(t('reservation.partySizeRequired'));
      return;
    }
    setError('');
    if (Number(table.capacity) < partySize) {
      const combo = suggestions.find((option) =>
        option.is_combined && option.tables.some((candidate) => String(candidate.id) === String(table.id))
      );
      if (combo) setSelectedSuggestion(combo);
      else setError(t('reservation.tableTooSmall', { name: tableName(table), capacity: table.capacity }));
      return;
    }
    const option = suggestions.find((suggestion) =>
      !suggestion.is_combined && String(suggestion.tables[0]?.id) === String(table.id)
    );
    if (option) setSelectedSuggestion(option);
    else setError(t('reservation.tableNotInSearch', { name: tableName(table) }));
  }

  async function handleSearch(event) {
    event.preventDefault();
    setError('');
    setSuggestions([]);
    setSelectedSuggestion(null);
    if (!form.party_size || Number(form.party_size) < 1) {
      setError(t('reservation.invalidPartySize'));
      return;
    }
    if (!form.reservation_date || !form.reservation_time) {
      setError(t('reservation.dateTimeRequired'));
      return;
    }
    if (!isReservationDateTimeFuture(form.reservation_date, form.reservation_time, now, openTime, closeTime)) {
      setError(t('reservation.dateTimeMustBeFuture', { open: openTime, close: closeTime }));
      return;
    }
    if (!isWithinReservationHours(form.reservation_time, openTime, closeTime)) {
      setError(t('reservation.outsideServiceHours', { open: openTime, close: closeTime }));
      return;
    }
    if (tablesError) {
      setError(tablesError);
      return;
    }

    setSearching(true);
    try {
      const openTables = tables.filter((table) => table.status === 'trong');
      const partySize = Number(form.party_size);
      const singles = getSmallestAdequateTables(openTables, partySize)
        .map((table) => ({
          key: `table-${table.id}`,
          tables: [table],
          total_capacity: Number(table.capacity),
          is_combined: false,
        }));

      let options = singles;
      if (!singles.length) {
        const positions = getTablePositions(tables);
        options = findAdjacentGroups(openTables, partySize, positions)
          .map((option) => ({ ...option, key: `combined-${tableIdsKey(option.tables)}` }));

        try {
          const recommendationRes = await reservationsApi.suggestTables(partySize);
          const recommendation = recommendationRes.data;
          if (recommendation?.is_combined && recommendation.tables?.length) {
            const recommendedTables = recommendation.tables
              .map((recommended) => openTables.find((table) => String(table.id) === String(recommended.id)))
              .filter(Boolean);
            const recommendedCapacity = recommendedTables.reduce((sum, table) => sum + Number(table.capacity), 0);
            const allRecommendedTablesAvailable = recommendedTables.length === recommendation.tables.length;
            if (
              allRecommendedTablesAvailable &&
              recommendedCapacity >= partySize &&
              connectedByPosition(recommendedTables, positions)
            ) {
              const option = {
                key: `combined-${tableIdsKey(recommendedTables)}`,
                tables: recommendedTables,
                total_capacity: recommendedCapacity,
                is_combined: true,
              };
              if (!options.some((existing) => existing.key === option.key)) options.unshift(option);
            }
          }
        } catch {
          // The visual neighbor matching remains available if the optional recommendation endpoint fails.
        }
      }

      setSuggestions(options);
      setSelectedSuggestion(options[0] || null);
      if (!options.length) {
        setError(t('reservation.noTablesForParty', { count: partySize }));
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSearching(false);
    }
  }

  async function handleCreateReservation() {
    if (!isReservationDateTimeFuture(form.reservation_date, form.reservation_time, new Date(), openTime, closeTime)) {
      setError(t('reservation.dateTimeMustBeFuture', { open: openTime, close: closeTime }));
      return;
    }
    if (!isWithinReservationHours(form.reservation_time, openTime, closeTime)) {
      setError(t('reservation.outsideServiceHours', { open: openTime, close: closeTime }));
      return;
    }
    if (!selectedSuggestion) {
      setError(t('reservation.selectTableFirst'));
      return;
    }
    if (!form.phone.trim()) {
      setError(t('reservation.phoneRequired'));
      return;
    }
    setError('');
    setHolding(true);
    try {
      const preorderItems = Object.entries(dishSelections).map(([dishId, selection]) => ({
        dish_id: Number(dishId),
        quantity: selection.quantity,
        note: selection.note.trim(),
      }));
      const response = await reservationsApi.createHold({
        party_size: Number(form.party_size),
        reservation_date: form.reservation_date,
        reservation_time: form.reservation_time,
        phone: form.phone.trim(),
        table_ids: selectedSuggestion.tables.map((table) => table.id),
        ...(preorderItems.length ? { preorder_items: preorderItems } : {}),
      });
      setHold(response.data);
    } catch (err) {
      setError(getErrorMessage(err));
      setSuggestions([]);
      setSelectedSuggestion(null);
    } finally {
      setHolding(false);
    }
  }

  function resetReservation() {
    setForm({
      party_size: '',
      reservation_date: '',
      reservation_time: '18:30',
      phone: profilePhone,
    });
    setSuggestions([]);
    setSelectedSuggestion(null);
    setHold(null);
    setRemainingSeconds(null);
    setDepositQr(null);
    setConfirmed(false);
    setDishSelections({});
    setError('');
  }

  const expired = hold && !confirmed && remainingSeconds === 0;
  return (
    <div className={`reservation-page ${embedded ? 'reservation-page-embedded' : ''}`}>
      <header className="reservation-hero">
        <div>
          <p className="reservation-eyebrow">{t('reservation.eyebrow')}</p>
          <h1>{t('reservation.title')}</h1>
          <p className="reservation-hero-copy">{t('reservation.description')}</p>
        </div>
        <Link to="/my-reservations" className="reservation-history-link"><CalendarDays size={15} /> {t('reservation.reservationHistory')}</Link>
      </header>

      <main className={`reservation-layout${!panelVisible ? ' panel-hidden' : ''}`}>
        <RestaurantFloor
          tables={tables}
          matches={suggestions}
          selectedTables={selectedSuggestion?.tables || []}
          searched={searched}
          loading={loading}
          error={tablesError}
          panelVisible={panelVisible}
          onTogglePanel={() => setPanelVisible((visible) => !visible)}
          onSelect={selectTable}
          isCustomerFacing
        />

        {panelVisible && (
          <aside className="reservation-panel">
            <div className="reservation-panel-head">
              <div className="reservation-panel-kicker"><span /> {t('reservation.onlineBooking')}</div>
              <h2>{hold ? t('reservation.yourReservation') : t('reservation.findTable')}</h2>
              <p>{t('reservation.formIntro')}</p>
            </div>

            {!hold ? (
              <>
                <form className="reservation-form" onSubmit={handleSearch}>
                  <label className="reservation-field">
                    <span className="reservation-label">{t('reservation.guestCount')} <small>{t('reservation.seatCountHint')}</small></span>
                    <span className="reservation-input-wrap">
                      <Users size={16} />
                      <input
                        type="number"
                        min="1"
                        max="30"
                        required
                        value={form.party_size}
                        onChange={(event) => updateForm('party_size', event.target.value)}
                        placeholder={t('reservation.guestCountPlaceholder')}
                      />
                    </span>
                  </label>
                  <label className="reservation-field">
                    <span className="reservation-label">{t('reservation.reservationDate')}</span>
                    <span className="reservation-input-wrap">
                      <CalendarDays size={16} />
                      <input
                        type="date"
                        min={minimumReservationDate}
                        required
                        value={form.reservation_date}
                        onChange={(event) => {
                          updateForm('reservation_date', event.target.value);
                          setSuggestions([]);
                          setSelectedSuggestion(null);
                          setError('');
                        }}
                      />
                    </span>
                    {minimumReservationDate > today && (
                      <small className="text-xs text-amber-700">{t('reservation.todayClosed')}</small>
                    )}
                  </label>
                  <div className="reservation-time-phone">
                    <label className="reservation-field">
                      <span className="reservation-label">{t('reservation.arrivalTime')}</span>
                      <span className="reservation-input-wrap reservation-time-control">
                        <Clock3 size={16} />
                        <span className="reservation-time-selects">
                          <select
                            aria-label={t('reservation.hour')}
                            value={reservationHour}
                            onChange={(event) => updateReservationTime(event.target.value, reservationMinute)}
                          >
                            {availableHours.map((hour) => <option key={hour} value={hour}>{hour}</option>)}
                          </select>
                          <span aria-hidden="true">:</span>
                          <select
                            aria-label={t('reservation.minute')}
                            value={reservationMinute}
                            onChange={(event) => updateReservationTime(reservationHour, event.target.value)}
                          >
                            {availableMinutes.map((minute) => <option key={minute} value={minute}>{minute}</option>)}
                          </select>
                        </span>
                      </span>
                      <small className="text-xs text-slate-500">{t('reservation.serviceHours', { open: openTime, close: closeTime })}</small>
                    </label>
                    <label className="reservation-field">
                      <span className="reservation-label">{t('reservation.phone')}</span>
                      <span className="reservation-input-wrap">
                        <MapPin size={16} />
                        <input
                          type="tel"
                          required
                          value={form.phone}
                          onChange={(event) => updateForm('phone', event.target.value)}
                          placeholder={t('reservation.phonePlaceholder')}
                        />
                      </span>
                      {profilePhoneError && <small className="text-xs text-clay-600">{t('reservation.profilePhoneError', { error: profilePhoneError })}</small>}
                    </label>
                  </div>
                  <button type="submit" disabled={searching || loading || tables.length === 0 || bookingDateTimeUnavailable} className="reservation-primary">
                    {searching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
                    {t('reservation.searchTables')}
                  </button>
                </form>

                {error && <div className="reservation-inline-error"><Alert type="error">{error}</Alert></div>}

                <div className="reservation-results" aria-live="polite">
                  {suggestions.length ? (
                    <>
                      <div className="reservation-results-heading">
                        <strong>{t(suggestions.some((option) => !option.is_combined) ? 'reservation.suitableTables' : 'reservation.combinedSuggestions')}</strong>
                        <span>{t('reservation.choices', { count: suggestions.length })}</span>
                      </div>
                      {!suggestions.some((option) => !option.is_combined) && (
                        <p className="reservation-combo-note">
                          {t('reservation.notEnoughSingleTables', { count: form.party_size })}
                        </p>
                      )}
                      <div className="reservation-option-list">
                        {suggestions.map((option) => (
                          <button
                            key={option.key}
                            type="button"
                            onClick={() => selectOption(option)}
                            className={`reservation-option${option.is_combined ? ' combo' : ''}${selectedSuggestion?.key === option.key ? ' active' : ''}`}
                            aria-pressed={selectedSuggestion?.key === option.key}
                          >
                            <span className="reservation-option-icon"><Users size={15} /></span>
                            <span className="reservation-option-info">
                              <strong>{option.is_combined
                                ? option.tables.map(tableName).join(' + ')
                                : t('reservation.floor.tableTitle', { name: tableName(option.tables[0]), count: option.total_capacity })}
                              </strong>
                              <small>{t(option.is_combined ? 'reservation.combineAdjacentTables' : 'reservation.availableTableSelect')}</small>
                            </span>
                            <span className="reservation-option-capacity">{t('reservation.tableCapacity', { count: option.total_capacity })}</span>
                          </button>
                        ))}
                      </div>
                      <div className="reservation-selected-summary">
                        <Check size={14} />
                        {selectedSuggestion
                          ? t('reservation.selecting', { tables: selectedSuggestion.tables.map(tableName).join(' + ') })
                          : t('reservation.notSelected')}
                      </div>
                    </>
                  ) : (
                    <div className="reservation-results-empty">
                      <MapPin size={20} />
                      {searched && error
                        ? t('reservation.noSuitableTableForGuests', { count: form.party_size })
                        : t('reservation.searchPrompt')}
                    </div>
                  )}
                </div>

                <section className="preorder-section">
                  <button
                    type="button"
                    className="preorder-toggle"
                    onClick={() => setShowDishMenu(true)}
                    aria-haspopup="dialog"
                  >
                    <span className="preorder-toggle-icon"><UtensilsCrossed size={16} /></span>
                    <span className="preorder-toggle-copy"><strong>{t('reservation.preorder')}</strong><small>{t('reservation.optionalCallConfirm')}</small></span>
                    {selectedDishCount > 0 && (
                      <span className="preorder-trigger-summary">
                        <span className="preorder-count">{selectedDishCount}</span>
                        <strong>{formatCurrency(selectedDishTotal, locale)}</strong>
                      </span>
                    )}
                    <ArrowRight size={17} className="preorder-trigger-arrow" />
                  </button>
                </section>

                <button
                  type="button"
                  disabled={!selectedSuggestion || holding}
                  onClick={handleCreateReservation}
                  className="reservation-confirm-button"
                >
                  {holding ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                  {holding ? t('reservation.holding') : t('reservation.continueBooking')}
                  <ArrowRight size={15} />
                </button>
                <p className="reservation-trust"><ShieldCheck size={14} /> {t('reservation.onlyDepositPolicy', { deposit: formatCurrency(50000, locale) })}</p>
              </>
            ) : (
              <div className="reservation-hold-content">
                {error && <div className="reservation-inline-error"><Alert type="error">{error}</Alert></div>}
                {expired ? (
                  <div className="reservation-hold-status">
                    <span className="hold-status-icon expired"><X size={22} /></span>
                    <h3>{t('reservation.expiredTitle')}</h3>
                    <p>{t('reservation.expiredDescription')}</p>
                    <button type="button" onClick={resetReservation} className="reservation-primary">{t('reservation.bookAgain')}</button>
                  </div>
                ) : confirmed ? (
                  <div className="reservation-hold-status">
                    <span className="hold-status-icon"><CheckCircle2 size={23} /></span>
                    <h3>{t('reservation.successTitle')}</h3>
                    <p>{t('reservation.depositConfirmed')}</p>
                    <Link to="/my-reservations" className="reservation-primary"><CalendarDays size={15} /> {t('reservation.viewMyReservation')}</Link>
                    <button type="button" onClick={resetReservation} className="reservation-reset-link">{t('reservation.anotherReservation')}</button>
                  </div>
                ) : (
                  <>
                    <div className="reservation-hold-summary">
                      <span>{t('reservation.reservationCode')} <strong>#{hold.reservation_id}</strong></span>
                      <span>{formatDate(form.reservation_date, locale)} · {form.reservation_time}</span>
                      <span>{t('reservation.tableForGuests', {
                        tables: selectedSuggestion?.tables.map(tableName).join(' + '),
                        count: form.party_size,
                      })}</span>
                    </div>
                    <div className="reservation-deposit-card">
                      <h3>{t('reservation.scanDeposit')}</h3>
                      {qrLoading ? (
                        <div className="reservation-qr-loading"><Loader2 size={22} className="animate-spin" />{t('reservation.loadingQr')}</div>
                      ) : depositQr?.qr_url ? (
                        <img src={depositQr.qr_url} alt={t('reservation.qrDepositAlt')} />
                      ) : (
                        <p className="reservation-qr-error">{t('reservation.qrUnavailable')}</p>
                      )}
                      {depositQr?.amount != null && <p className="reservation-deposit-amount">{formatCurrency(depositQr.amount, locale)}</p>}
                      {depositQr?.transaction_code && <p className="reservation-transfer-code">{t('reservation.transferContent')} <strong>{depositQr.transaction_code}</strong></p>}
                    </div>
                    <div className="reservation-countdown"><Clock3 size={16} /> {t('reservation.holdTime')} <strong>{remainingSeconds !== null ? countdownText(remainingSeconds) : '--:--'}</strong></div>
                    <p className="reservation-deposit-note">{t('reservation.depositUpdateInfo')}</p>
                  </>
                )}
              </div>
            )}

            <div className="reservation-panel-foot"><ShieldCheck size={15} /> {t('reservation.privacyNote')}</div>
          </aside>
        )}
      </main>

      {showDishMenu && (
        <Modal
          title={t('reservation.preorder')}
          onClose={() => setShowDishMenu(false)}
          widthClass="max-w-6xl"
        >
          <div className="preorder-picker">
            <p className="preorder-disclaimer">{t('reservation.preorderDisclaimer')}</p>
            <section className="preorder-recommendations" aria-labelledby="preorder-recommendations-heading">
              <h3 id="preorder-recommendations-heading" className="preorder-recommendations-title">
                <Sparkles size={16} aria-hidden="true" />
                {t('reservation.dishSuggestions')}
              </h3>
              {dishRecommendationsError && <Alert type="error">{dishRecommendationsError}</Alert>}
              {dishRecommendationsLoading ? (
                <div className="preorder-loading">
                  <Loader2 size={16} className="animate-spin" />
                  {t('reservation.loadingDishSuggestions')}
                </div>
              ) : recommendationGroups.length > 0 ? (
                <div className="preorder-suggestion-groups">
                  {recommendationGroups.map((group) => (
                    <section key={group.key} aria-label={group.title}>
                      <h4 className="preorder-suggestion-heading">{group.title}</h4>
                      <div className="preorder-suggestion-list">
                        {group.dishes.map((dish) => {
                          const dishId = Number(dish.dish_id);
                          const isSelected = Boolean(dishSelections[dishId]);
                          return (
                            <article key={dishId} className="preorder-suggestion">
                              {dish.image_url ? (
                                <img src={dish.image_url} alt="" />
                              ) : (
                                <span className="preorder-suggestion-placeholder">
                                  <Utensils size={17} aria-hidden="true" />
                                </span>
                              )}
                              <span className="preorder-suggestion-info">
                                <small>{dish.category || t('reservation.uncategorizedCategory')}</small>
                                <strong>{dish.name}</strong>
                                <b>{formatCurrency(dish.price, locale)}</b>
                              </span>
                              <button
                                type="button"
                                disabled={isSelected}
                                onClick={() => toggleDish(dishId)}
                                aria-label={t(isSelected
                                  ? 'reservation.suggestedDishAdded'
                                  : 'reservation.addSuggestedDish', { name: dish.name })}
                              >
                                {isSelected
                                  ? t('reservation.suggestedDishAddedShort')
                                  : t('reservation.addSuggestedDishShort')}
                              </button>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              ) : !dishRecommendationsError ? (
                <p className="preorder-suggestion-empty">
                  {t(selectedDishIds.length > 0
                    ? 'reservation.noComplementarySuggestions'
                    : 'reservation.noDishSuggestions')}
                </p>
              ) : null}
            </section>
            {dishesLoading ? (
              <div className="preorder-loading"><Loader2 size={20} className="animate-spin" />{t('reservation.loadingMenu')}</div>
            ) : dishesError ? (
              <Alert type="error">{dishesError}</Alert>
            ) : dishes.length === 0 ? (
              <p className="preorder-empty">{t('reservation.noAvailableDishes')}</p>
            ) : (
              <>
                <div className="preorder-picker-toolbar">
                  <label className="preorder-search">
                    <Search size={18} aria-hidden="true" />
                    <input
                      type="search"
                      value={dishSearch}
                      onChange={(event) => setDishSearch(event.target.value)}
                      placeholder={t('dishes.searchPlaceholder')}
                      aria-label={t('dishes.searchLabel')}
                      autoComplete="off"
                    />
                    {dishSearch && (
                      <button type="button" onClick={() => setDishSearch('')} aria-label={t('reservation.clearDishSearch')}>
                        <X size={16} />
                      </button>
                    )}
                  </label>
                  <span className="preorder-picker-count">{t('reservation.availableDishCount', { count: filteredDishes.length })}</span>
                </div>
                <div className="preorder-category-filters" role="group" aria-label={t('reservation.dishCategories')}>
                  <button
                    type="button"
                    className={!selectedDishCategory ? 'active' : ''}
                    aria-pressed={!selectedDishCategory}
                    onClick={() => setSelectedDishCategory('')}
                  >
                    {t('reservation.allDishCategories')}
                  </button>
                  {dishCategories.map((category) => (
                    <button
                      type="button"
                      key={category}
                      className={selectedDishCategory === category ? 'active' : ''}
                      aria-pressed={selectedDishCategory === category}
                      onClick={() => setSelectedDishCategory(category)}
                    >
                      {category}
                    </button>
                  ))}
                </div>
                <div ref={dishPickerRef} className="preorder-dish-list preorder-picker-grid">
                  {filteredDishes.length === 0 ? (
                    <p className="preorder-empty">{t('reservation.noMatchingDishes')}</p>
                  ) : orderedDishes.map((dish) => {
                    const selection = dishSelections[dish.id];
                    return (
                      <article key={dish.id} className={`preorder-dish${selection ? ' selected' : ''}`}>
                        <button
                          type="button"
                          className="preorder-dish-main"
                          onClick={() => toggleDish(dish.id)}
                          aria-pressed={Boolean(selection)}
                        >
                          {dish.image_url ? (
                            <img className="preorder-dish-image" src={dish.image_url} alt={dish.name} />
                          ) : (
                            <span className="preorder-dish-placeholder"><Utensils size={22} /></span>
                          )}
                          <span className="preorder-dish-info">
                            <small>{dish.category || t('reservation.uncategorizedCategory')}</small>
                            <strong>{dish.name}</strong>
                            {dish.description && <small>{dish.description}</small>}
                            <b>{formatCurrency(dish.price, locale)}</b>
                          </span>
                        </button>
                        {selection && (
                          <div className="preorder-customize">
                            <div className="preorder-quantity">
                              <button type="button" onClick={() => updateDish(dish.id, 'quantity', selection.quantity - 1)} disabled={selection.quantity <= 1} aria-label={t('reservation.decreaseQuantity', { name: dish.name })}><Minus size={14} /></button>
                              <span>{selection.quantity}</span>
                              <button type="button" onClick={() => updateDish(dish.id, 'quantity', selection.quantity + 1)} aria-label={t('reservation.increaseQuantity', { name: dish.name })}><Plus size={14} /></button>
                            </div>
                            <input
                              type="text"
                              value={selection.note}
                              onChange={(event) => updateDish(dish.id, 'note', event.target.value)}
                              placeholder={t('reservation.dishNotePlaceholder')}
                              aria-label={t('reservation.dishNoteLabel', { name: dish.name })}
                            />
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </>
            )}

            {selectedDishCount > 0 && (
              <div className="preorder-modal-totals">
                <div className="preorder-total">
                  <span><ShoppingBag size={16} /> {t('reservation.selectedDishes', { count: selectedDishCount })}</span>
                  <strong>{formatCurrency(selectedDishTotal, locale)}</strong>
                </div>
                <div className="preorder-total">
                  <span>{t('reservation.depositHalf')}</span>
                  <strong>{formatCurrency(Math.round(selectedDishTotal / 2), locale)}</strong>
                </div>
              </div>
            )}
            <div className="preorder-modal-footer">
              <button type="button" className="btn-primary justify-center" onClick={() => setShowDishMenu(false)}>
                {t('reservation.preorderDone')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
