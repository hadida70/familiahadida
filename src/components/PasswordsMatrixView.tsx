import React, { useState, useMemo } from 'react';
import {
  Plus,
  Search,
  Copy,
  Check,
  Edit2,
  Trash2,
  Eye,
  EyeOff,
  X,
  ExternalLink,
  KeyRound,
  User,
  Globe,
  FileText,
  Hash,
  Layers,
  Filter,
  CheckCircle2,
  Briefcase,
  Lock,
} from 'lucide-react';
import { Member, PasswordItem } from '../types';
import { getMemberColorTheme } from '../lib/memberColors';
import { sounds } from '../lib/sound';

export const MATRIX_CATEGORY = 'MATRIZ_TRAMITES';
const MATRIX_PREFIX = '__MATRIX_CELL_V1__:';

export interface MatrixCustomField {
  id: string;
  label: string;
  value: string;
}

export interface MatrixCellData {
  username: string;
  password: string;
  pin: string;
  url: string;
  notes: string;
  customFields: MatrixCustomField[];
}

const EMPTY_CELL: MatrixCellData = {
  username: '',
  password: '',
  pin: '',
  url: '',
  notes: '',
  customFields: [],
};

export function parseMatrixCell(item?: PasswordItem | null): MatrixCellData {
  if (!item) return { ...EMPTY_CELL, customFields: [] };
  if (item.notes && item.notes.startsWith(MATRIX_PREFIX)) {
    try {
      const parsed = JSON.parse(item.notes.slice(MATRIX_PREFIX.length));
      return {
        username: parsed.username ?? item.email ?? '',
        password: parsed.password ?? item.password ?? '',
        pin: parsed.pin ?? '',
        url: parsed.url ?? '',
        notes: parsed.notes ?? '',
        customFields: Array.isArray(parsed.customFields) ? parsed.customFields : [],
      };
    } catch {
      // fall through
    }
  }
  return {
    username: item.email || '',
    password: item.password || '',
    pin: '',
    url: '',
    notes: item.notes || '',
    customFields: [],
  };
}

export function serializeMatrixCell(data: MatrixCellData): string {
  return MATRIX_PREFIX + JSON.stringify(data);
}

function hasAnyCellData(data: MatrixCellData): boolean {
  if (
    data.username.trim() ||
    data.password.trim() ||
    data.pin.trim() ||
    data.url.trim() ||
    data.notes.trim()
  ) {
    return true;
  }
  return data.customFields.some((f) => f.label.trim() || f.value.trim());
}

function countFilledFields(data: MatrixCellData): number {
  let count = 0;
  if (data.username.trim()) count++;
  if (data.password.trim()) count++;
  if (data.pin.trim()) count++;
  if (data.url.trim()) count++;
  if (data.notes.trim()) count++;
  count += data.customFields.filter((f) => f.label.trim() || f.value.trim()).length;
  return count;
}

interface PasswordsMatrixViewProps {
  passwords: PasswordItem[];
  members: Member[];
  isAdmin: boolean;
  onAddPassword: (password: Partial<PasswordItem>) => void;
  onUpdatePassword: (id: string, updates: Partial<PasswordItem>) => void;
  onDeletePassword: (id: string) => void;
  onLock?: () => void;
}

export const PasswordsMatrixView: React.FC<PasswordsMatrixViewProps> = ({
  passwords,
  members,
  isAdmin,
  onAddPassword,
  onUpdatePassword,
  onDeletePassword,
  onLock,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string>('all');
  const [focusedService, setFocusedService] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [revealedCells, setRevealedCells] = useState<Record<string, boolean>>({});

  const toggleRevealCell = (cellKey: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setRevealedCells((prev) => ({ ...prev, [cellKey]: !prev[cellKey] }));
  };

  // Add Service Modal state
  const [isAddServiceOpen, setIsAddServiceOpen] = useState(false);
  const [newServiceName, setNewServiceName] = useState('');
  const [focusOnCreate, setFocusOnCreate] = useState(true);

  // Rename Service Modal state
  const [renamingService, setRenamingService] = useState<string | null>(null);
  const [renameServiceValue, setRenameServiceValue] = useState('');

  // Cell Edit Modal state
  const [editingCell, setEditingCell] = useState<{
    serviceName: string;
    member: Member;
    existingItem?: PasswordItem;
  } | null>(null);
  const [cellForm, setCellForm] = useState<MatrixCellData>({ ...EMPTY_CELL, customFields: [] });
  const [showPasswordInModal, setShowPasswordInModal] = useState(true);

  // Only matrix records
  const matrixRecords = useMemo(
    () => passwords.filter((p) => p.category === MATRIX_CATEGORY),
    [passwords]
  );

  // Build unique service rows & lookup map: serviceName -> memberId -> PasswordItem
  const { allServices, cellMap } = useMemo(() => {
    const serviceSet = new Map<string, string>(); // lower -> display name
    const map = new Map<string, Map<string, PasswordItem>>();

    matrixRecords.forEach((rec) => {
      const name = (rec.website || '').trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (!serviceSet.has(key)) {
        serviceSet.set(key, name);
      }
      const canonicalName = serviceSet.get(key)!;
      if (!map.has(canonicalName)) {
        map.set(canonicalName, new Map());
      }
      if (rec.memberId && rec.memberId !== '__service_row__') {
        map.get(canonicalName)!.set(rec.memberId, rec);
      }
    });

    const sortedServices = Array.from(serviceSet.values()).sort((a, b) =>
      a.localeCompare(b, 'es', { sensitivity: 'base' })
    );

    return { allServices: sortedServices, cellMap: map };
  }, [matrixRecords]);

  // Visible columns (filtered by selectedUserId, and optionally by search if search matches a member name exclusively)
  const visibleMembers = useMemo(() => {
    if (selectedUserId !== 'all') {
      return members.filter((m) => m.id === selectedUserId);
    }
    return members;
  }, [members, selectedUserId]);

  // Instant search filtering across service name, user names, and cell contents
  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q && focusedService) {
      return allServices.filter((s) => s.toLowerCase() === focusedService.toLowerCase());
    }
    if (!q) return allServices;

    // Check if search matches any member name
    const matchingMemberIds = new Set(
      members.filter((m) => m.name.toLowerCase().includes(q)).map((m) => m.id)
    );

    return allServices.filter((serviceName) => {
      if (serviceName.toLowerCase().includes(q)) return true;

      const rowCells = cellMap.get(serviceName);
      if (!rowCells) return false;

      for (const [mId, rec] of rowCells.entries()) {
        if (selectedUserId !== 'all' && mId !== selectedUserId) continue;
        const parsed = parseMatrixCell(rec);
        if (matchingMemberIds.has(mId) && hasAnyCellData(parsed)) return true;
        if (
          parsed.username.toLowerCase().includes(q) ||
          parsed.url.toLowerCase().includes(q) ||
          parsed.notes.toLowerCase().includes(q) ||
          parsed.pin.toLowerCase().includes(q) ||
          parsed.customFields.some(
            (f) => f.label.toLowerCase().includes(q) || f.value.toLowerCase().includes(q)
          )
        ) {
          return true;
        }
      }
      return false;
    });
  }, [allServices, searchQuery, focusedService, members, cellMap, selectedUserId]);

  const handleCopy = (text: string, key: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!text) return;
    navigator.clipboard.writeText(text);
    sounds.playCheckSound();
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1800);
  };

  // Add new service/trámite row
  const handleCreateService = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newServiceName.trim();
    if (!trimmed) return;

    const alreadyExists = allServices.some((s) => s.toLowerCase() === trimmed.toLowerCase());
    if (!alreadyExists) {
      onAddPassword({
        website: trimmed,
        email: '',
        password: '',
        notes: serializeMatrixCell({ ...EMPTY_CELL, customFields: [] }),
        category: MATRIX_CATEGORY,
        memberId: '__service_row__',
        color: 'yellow',
      });
      sounds.playAddSound();
    }

    if (focusOnCreate) {
      setFocusedService(trimmed);
      setSearchQuery('');
      setSelectedUserId('all');
    }

    setNewServiceName('');
    setIsAddServiceOpen(false);
  };

  // Rename service row across all its cells
  const handleConfirmRenameService = (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingService) return;
    const trimmed = renameServiceValue.trim();
    if (!trimmed || trimmed === renamingService) {
      setRenamingService(null);
      return;
    }

    const matchingRecords = matrixRecords.filter(
      (r) => (r.website || '').trim().toLowerCase() === renamingService.toLowerCase()
    );
    matchingRecords.forEach((rec) => {
      onUpdatePassword(rec.id, { website: trimmed });
    });

    sounds.playCheckSound();
    setRenamingService(null);
    setRenameServiceValue('');
  };

  // Delete entire service row
  const handleDeleteService = (serviceName: string) => {
    const matchingRecords = matrixRecords.filter(
      (r) => (r.website || '').trim().toLowerCase() === serviceName.toLowerCase()
    );
    const filledCount = matchingRecords.filter(
      (r) => r.memberId !== '__service_row__' && hasAnyCellData(parseMatrixCell(r))
    ).length;

    const msg =
      filledCount > 0
        ? `¿Eliminar el trámite/servicio "${serviceName}" y los datos guardados en ${filledCount} usuario(s)?`
        : `¿Eliminar el trámite/servicio "${serviceName}"?`;

    if (!window.confirm(msg)) return;
    matchingRecords.forEach((rec) => onDeletePassword(rec.id));
  };

  // Open cell edit modal
  const handleOpenCellModal = (serviceName: string, member: Member) => {
    const existingItem = cellMap.get(serviceName)?.get(member.id);
    const parsed = parseMatrixCell(existingItem);
    setEditingCell({ serviceName, member, existingItem });
    setCellForm({
      ...parsed,
      customFields: parsed.customFields.map((f) => ({ ...f })),
    });
    setShowPasswordInModal(true);
  };

  const handleAddCustomField = () => {
    setCellForm((prev) => ({
      ...prev,
      customFields: [
        ...prev.customFields,
        { id: 'cf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), label: '', value: '' },
      ],
    }));
  };

  const handleUpdateCustomField = (id: string, key: 'label' | 'value', val: string) => {
    setCellForm((prev) => ({
      ...prev,
      customFields: prev.customFields.map((f) => (f.id === id ? { ...f, [key]: val } : f)),
    }));
  };

  const handleRemoveCustomField = (id: string) => {
    setCellForm((prev) => ({
      ...prev,
      customFields: prev.customFields.filter((f) => f.id !== id),
    }));
  };

  const handleSaveCell = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCell) return;

    const cleanedData: MatrixCellData = {
      username: cellForm.username.trim(),
      password: cellForm.password.trim(),
      pin: cellForm.pin.trim(),
      url: cellForm.url.trim(),
      notes: cellForm.notes.trim(),
      customFields: cellForm.customFields
        .map((f) => ({ ...f, label: f.label.trim(), value: f.value.trim() }))
        .filter((f) => f.label || f.value),
    };

    const serialized = serializeMatrixCell(cleanedData);

    if (editingCell.existingItem) {
      if (!hasAnyCellData(cleanedData)) {
        // Ensure service row stays alive if this was the last record for it
        const siblingCount = matrixRecords.filter(
          (r) =>
            r.id !== editingCell.existingItem!.id &&
            (r.website || '').trim().toLowerCase() === editingCell.serviceName.toLowerCase()
        ).length;
        if (siblingCount === 0) {
          onUpdatePassword(editingCell.existingItem.id, {
            memberId: '__service_row__',
            email: '',
            password: '',
            notes: serializeMatrixCell({ ...EMPTY_CELL, customFields: [] }),
          });
        } else {
          onDeletePassword(editingCell.existingItem.id);
        }
      } else {
        onUpdatePassword(editingCell.existingItem.id, {
          website: editingCell.serviceName,
          email: cleanedData.username,
          password: cleanedData.password,
          notes: serialized,
          category: MATRIX_CATEGORY,
          memberId: editingCell.member.id,
        });
      }
    } else if (hasAnyCellData(cleanedData)) {
      onAddPassword({
        website: editingCell.serviceName,
        email: cleanedData.username,
        password: cleanedData.password,
        notes: serialized,
        category: MATRIX_CATEGORY,
        memberId: editingCell.member.id,
        color: 'yellow',
      });
    }

    sounds.playCheckSound();
    setEditingCell(null);
  };

  const handleClearCell = () => {
    if (!editingCell?.existingItem) {
      setEditingCell(null);
      return;
    }
    if (
      !window.confirm(
        `¿Vaciar todos los datos de ${editingCell.member.name} en "${editingCell.serviceName}"?`
      )
    ) {
      return;
    }

    const siblingCount = matrixRecords.filter(
      (r) =>
        r.id !== editingCell.existingItem!.id &&
        (r.website || '').trim().toLowerCase() === editingCell.serviceName.toLowerCase()
    ).length;

    if (siblingCount === 0) {
      onUpdatePassword(editingCell.existingItem.id, {
        memberId: '__service_row__',
        email: '',
        password: '',
        notes: serializeMatrixCell({ ...EMPTY_CELL, customFields: [] }),
      });
    } else {
      onDeletePassword(editingCell.existingItem.id);
    }

    setEditingCell(null);
  };

  if (!isAdmin) return null;

  return (
    <div className="space-y-4">
      {/* ================= TOP CONTROLS: SEARCH + ADD SERVICE + USER FILTER ================= */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {/* Instant Search Bar */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (focusedService) setFocusedService(null);
              }}
              placeholder="Buscar trámite, servicio, usuario o dato al instante..."
              className="w-full pl-10 pr-8 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-900 dark:text-white placeholder-slate-400 outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                title="Limpiar búsqueda"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Quick Trámite Filter Selector (isolate any existing or new trámite) */}
          {allServices.length > 0 && (
            <select
              value={focusedService || ''}
              onChange={(e) => {
                const val = e.target.value;
                setFocusedService(val || null);
                if (val) setSearchQuery('');
              }}
              className="px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 cursor-pointer shrink-0 max-w-full sm:max-w-[220px]"
              title="Seleccionar un solo trámite para trabajar sin distracciones"
            >
              <option value="">Todos los trámites ({allServices.length})</option>
              {allServices.map((s) => (
                <option key={s} value={s}>
                  📌 {s}
                </option>
              ))}
            </select>
          )}

          {/* Add New Service Button */}
          <button
            type="button"
            onClick={() => {
              setNewServiceName('');
              setIsAddServiceOpen(true);
            }}
            className="px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-xs border border-amber-600 transition-all cursor-pointer shrink-0 active:scale-98"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>Agregar Servicio / Trámite</span>
          </button>

          {onLock && (
            <button
              type="button"
              onClick={onLock}
              className="px-3 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shrink-0 border border-slate-200 dark:border-slate-700"
              title="Bloquear sección de Claves"
            >
              <Lock className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden sm:inline">Bloquear</span>
            </button>
          )}
        </div>

        {/* User Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
          <span className="text-[11px] font-black text-slate-400 uppercase flex items-center gap-1 shrink-0 mr-1">
            <Filter className="w-3 h-3" />
            <span>Usuario:</span>
          </span>
          <button
            type="button"
            onClick={() => setSelectedUserId('all')}
            className={`px-3 py-1 rounded-xl font-bold transition-all cursor-pointer shrink-0 border ${
              selectedUserId === 'all'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent font-black shadow-2xs'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
            }`}
          >
            Todos ({members.length})
          </button>
          {members.map((m) => {
            const isSelected = selectedUserId === m.id;
            const theme = getMemberColorTheme(m, m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedUserId(isSelected ? 'all' : m.id)}
                className={`px-3 py-1 rounded-xl font-bold transition-all cursor-pointer shrink-0 flex items-center gap-1.5 border ${
                  isSelected
                    ? `${theme.badge} font-black ring-1 ring-current/30 shadow-2xs`
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${theme.dot}`} />
                <span>{m.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ================= FOCUSED SINGLE SERVICE BANNER ================= */}
      {focusedService && !searchQuery.trim() && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Briefcase className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
              Mostrando solo: <strong className="text-slate-950 dark:text-white">{focusedService}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFocusedService(null)}
            className="px-3 py-1 rounded-xl bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-slate-800 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 font-black text-[11px] cursor-pointer shrink-0 shadow-2xs"
          >
            Ver todos los trámites ({allServices.length})
          </button>
        </div>
      )}

      {/* ================= MATRIX TABLE (ROWS = TRÁMITES / SERVICES, COLS = USERS) ================= */}
      {filteredServices.length > 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
          <div className="overflow-auto max-h-[72vh]">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-20">
                <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                  <th className="sticky left-0 top-0 z-30 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-[11px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 border-r border-slate-200 dark:border-slate-700 min-w-[190px] sm:min-w-[220px]">
                    <div className="flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5 text-amber-600" />
                      <span>Trámite / Servicio ({filteredServices.length})</span>
                    </div>
                  </th>
                  {visibleMembers.map((member) => {
                    const theme = getMemberColorTheme(member, member.id);
                    return (
                      <th
                        key={member.id}
                        className="px-3 py-3 text-center border-r last:border-r-0 border-slate-200/80 dark:border-slate-700/80 min-w-[215px]"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedUserId(selectedUserId === member.id ? 'all' : member.id)
                          }
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black border cursor-pointer transition-transform hover:scale-105 ${theme.badge}`}
                          title={`Filtrar columna de ${member.name}`}
                        >
                          <span className={`w-2 h-2 rounded-full ${theme.dot}`} />
                          <span>{member.name}</span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {filteredServices.map((serviceName) => {
                  const rowCells = cellMap.get(serviceName);
                  return (
                    <tr
                      key={serviceName}
                      className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20 transition-colors group/row"
                    >
                      {/* Sticky Service / Trámite Header Cell */}
                      <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 group-hover/row:bg-slate-50/90 dark:group-hover/row:bg-slate-800/60 px-4 py-3 border-r border-slate-200 dark:border-slate-700 align-middle">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const isCurrentlyFocused =
                                focusedService?.toLowerCase() === serviceName.toLowerCase();
                              setFocusedService(isCurrentlyFocused ? null : serviceName);
                              setSearchQuery('');
                            }}
                            className="text-left text-xs sm:text-sm font-black text-slate-900 dark:text-white hover:text-amber-700 dark:hover:text-amber-400 break-words cursor-pointer transition-colors"
                            title={
                              focusedService?.toLowerCase() === serviceName.toLowerCase()
                                ? 'Clic para volver a ver todos los trámites'
                                : 'Clic para ver solo este trámite y los usuarios'
                            }
                          >
                            {serviceName}
                          </button>
                          <div className="flex items-center gap-0.5 opacity-70 group-hover/row:opacity-100 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingService(serviceName);
                                setRenameServiceValue(serviceName);
                              }}
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                              title="Renombrar servicio"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteService(serviceName)}
                              className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              title="Eliminar fila completa"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </td>

                      {/* Intersection Cells per User */}
                      {visibleMembers.map((member) => {
                        const existingItem = rowCells?.get(member.id);
                        const cellData = parseMatrixCell(existingItem);
                        const filledCount = countFilledFields(cellData);
                        const hasData = filledCount > 0;
                        const copyPwdKey = `pwd_${serviceName}_${member.id}`;

                        return (
                          <td
                            key={member.id}
                            onClick={() => handleOpenCellModal(serviceName, member)}
                            className="p-1.5 border-r last:border-r-0 border-slate-200/70 dark:border-slate-800 align-middle cursor-pointer"
                          >
                            {hasData ? (
                              <div className="p-2 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 hover:border-amber-500 transition-all space-y-1">
                                {cellData.username && (
                                  <div className="flex items-center gap-1 text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate px-0.5">
                                    <User className="w-3 h-3 text-amber-600 shrink-0" />
                                    <span className="truncate">{cellData.username}</span>
                                  </div>
                                )}

                                {cellData.password && (
                                  <div className="flex items-center justify-between gap-1 bg-white dark:bg-slate-900 px-2 py-1 rounded-lg border border-amber-300/80 dark:border-amber-800/70">
                                    <span
                                      className={`font-mono select-all whitespace-nowrap overflow-x-auto scrollbar-none leading-tight ${
                                        revealedCells[copyPwdKey]
                                          ? 'text-[13px] font-black text-slate-950 dark:text-white tracking-normal'
                                          : 'text-xs font-black text-slate-800 dark:text-slate-200 tracking-widest'
                                      }`}
                                    >
                                      {revealedCells[copyPwdKey] ? cellData.password : '••••••••'}
                                    </span>
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={(e) => toggleRevealCell(copyPwdKey, e)}
                                        className="p-0.5 rounded text-slate-700 dark:text-slate-200 hover:bg-amber-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                                        title={
                                          revealedCells[copyPwdKey]
                                            ? 'Ocultar contraseña'
                                            : 'Ver contraseña'
                                        }
                                      >
                                        {revealedCells[copyPwdKey] ? (
                                          <EyeOff className="w-3.5 h-3.5" />
                                        ) : (
                                          <Eye className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => handleCopy(cellData.password, copyPwdKey, e)}
                                        className="p-0.5 rounded text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-slate-800 hover:text-red-600 cursor-pointer shrink-0"
                                        title="Copiar contraseña"
                                      >
                                        {copiedKey === copyPwdKey ? (
                                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        ) : (
                                          <Copy className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {!cellData.username && !cellData.password && cellData.pin && (
                                  <div className="flex items-center gap-1 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300 truncate">
                                    <Hash className="w-3 h-3 text-amber-600 shrink-0" />
                                    <span className="truncate">PIN: {cellData.pin}</span>
                                  </div>
                                )}

                                {!cellData.username &&
                                  !cellData.password &&
                                  !cellData.pin &&
                                  cellData.customFields[0] && (
                                    <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                                      {cellData.customFields[0].label}: {cellData.customFields[0].value}
                                    </div>
                                  )}
                              </div>
                            ) : (
                              <div className="min-h-[42px] rounded-xl border border-dashed border-slate-200/80 dark:border-slate-800 hover:border-amber-400 hover:bg-amber-50/40 dark:hover:bg-amber-950/20 flex items-center justify-center text-slate-300 hover:text-amber-700 dark:hover:text-amber-400 transition-all">
                                <Plus className="w-3.5 h-3.5" />
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3 shadow-2xs">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 flex items-center justify-center mx-auto border border-amber-200 dark:border-amber-900/60">
            <Briefcase className="w-6 h-6" />
          </div>
          <h3 className="text-base font-black text-slate-900 dark:text-white">
            {searchQuery.trim()
              ? `No se encontraron trámites para "${searchQuery}"`
              : 'Aún no hay trámites ni servicios en la matriz'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {searchQuery.trim()
              ? 'Prueba con otro nombre de servicio, usuario o limpia el buscador.'
              : 'Agrega tu primer servicio o trámite (ej: Banco, Bituaj Leumi, Seguro, AFIP) y luego haz clic en la celda de cada usuario para guardar sus claves y campos.'}
          </p>
          {!searchQuery.trim() && (
            <button
              type="button"
              onClick={() => {
                setNewServiceName('');
                setIsAddServiceOpen(true);
              }}
              className="px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 shadow-xs border border-amber-600 cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>Agregar Primer Servicio / Trámite</span>
            </button>
          )}
        </div>
      )}

      {/* ================= MODAL: ADD NEW SERVICE / TRÁMITE ================= */}
      {isAddServiceOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsAddServiceOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center border border-amber-200 dark:border-amber-900">
                  <Briefcase className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                    Nuevo Servicio o Trámite
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Se agregará como una nueva fila en la matriz
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddServiceOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateService} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-black text-slate-700 dark:text-slate-300 mb-1.5">
                  Nombre del Trámite / Servicio
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newServiceName}
                  onChange={(e) => setNewServiceName(e.target.value)}
                  placeholder="Ej: Banco Hapoalim, Bituaj Leumi, Maccabi, Gov.il..."
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={focusOnCreate}
                  onChange={(e) => setFocusOnCreate(e.target.checked)}
                  className="w-4 h-4 rounded accent-amber-500 cursor-pointer shrink-0"
                />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Mostrar solo este trámite y los usuarios al agregar
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddServiceOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!newServiceName.trim()}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-slate-950 font-black text-xs border border-amber-600 shadow-xs cursor-pointer"
                >
                  Agregar Fila
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: RENAME SERVICE ================= */}
      {renamingService && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setRenamingService(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                Renombrar Servicio / Trámite
              </h3>
              <button
                type="button"
                onClick={() => setRenamingService(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmRenameService} className="p-5 space-y-4">
              <input
                type="text"
                required
                autoFocus
                value={renameServiceValue}
                onChange={(e) => setRenameServiceValue(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/40"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRenamingService(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs border border-amber-600 cursor-pointer"
                >
                  Guardar Nombre
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= CLEAN CELL EDIT MODAL (MULTIPLE FIELDS PER INTERSECTION) ================= */}
      {editingCell && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => setEditingCell(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-black bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                    {editingCell.serviceName}
                  </span>
                  <span className="text-slate-400 font-bold">×</span>
                  {(() => {
                    const mTheme = getMemberColorTheme(editingCell.member, editingCell.member.id);
                    return (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-black border ${mTheme.badge}`}
                      >
                        <span className={`w-2 h-2 rounded-full ${mTheme.dot}`} />
                        <span>{editingCell.member.name}</span>
                      </span>
                    );
                  })()}
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Edita o agrega múltiples campos para esta celda
                </p>
              </div>

              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form Body */}
            <form onSubmit={handleSaveCell} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-5 space-y-3.5 overflow-y-auto flex-1">
                {/* 1. Usuario / Correo */}
                <div>
                  <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mb-1">
                    <User className="w-3.5 h-3.5 text-amber-600" />
                    <span>Usuario / Correo / ID</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={cellForm.username}
                      onChange={(e) => setCellForm({ ...cellForm, username: e.target.value })}
                      placeholder="Ej: usuario@correo.com o número de documento"
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-amber-500"
                    />
                    {cellForm.username && (
                      <button
                        type="button"
                        onClick={() => handleCopy(cellForm.username, 'modal_user')}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                        title="Copiar"
                      >
                        {copiedKey === 'modal_user' ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* 2. Contraseña / Clave */}
                <div>
                  <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mb-1">
                    <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                    <span>Contraseña / Clave</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <input
                        type={showPasswordInModal ? 'text' : 'password'}
                        value={cellForm.password}
                        onChange={(e) => setCellForm({ ...cellForm, password: e.target.value })}
                        placeholder="Escribe la contraseña..."
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm sm:text-base font-mono font-black tracking-wide text-slate-950 dark:text-white outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasswordInModal((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        title={showPasswordInModal ? 'Ocultar' : 'Mostrar'}
                      >
                        {showPasswordInModal ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    {cellForm.password && (
                      <button
                        type="button"
                        onClick={() => handleCopy(cellForm.password, 'modal_pwd')}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                        title="Copiar contraseña"
                      >
                        {copiedKey === 'modal_pwd' ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* 3. PIN / Código & URL */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mb-1">
                      <Hash className="w-3.5 h-3.5 text-amber-600" />
                      <span>PIN / Código</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={cellForm.pin}
                        onChange={(e) => setCellForm({ ...cellForm, pin: e.target.value })}
                        placeholder="Ej: 1234"
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-mono text-slate-900 dark:text-white outline-none focus:border-amber-500"
                      />
                      {cellForm.pin && (
                        <button
                          type="button"
                          onClick={() => handleCopy(cellForm.pin, 'modal_pin')}
                          className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                          title="Copiar PIN"
                        >
                          {copiedKey === 'modal_pin' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mb-1">
                      <Globe className="w-3.5 h-3.5 text-amber-600" />
                      <span>Página Web / Enlace</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={cellForm.url}
                        onChange={(e) => setCellForm({ ...cellForm, url: e.target.value })}
                        placeholder="https://..."
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-amber-500"
                      />
                      {cellForm.url.trim() && (
                        <a
                          href={
                            cellForm.url.startsWith('http')
                              ? cellForm.url
                              : `https://${cellForm.url}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 shrink-0"
                          title="Abrir enlace"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                {/* 4. Dynamic Multiple Custom Fields */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-amber-600" />
                      <span>Campos Adicionales ({cellForm.customFields.length})</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleAddCustomField}
                      className="px-2.5 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3 stroke-[3]" />
                      <span>Agregar campo</span>
                    </button>
                  </div>

                  {cellForm.customFields.length > 0 ? (
                    <div className="space-y-2">
                      {cellForm.customFields.map((field) => (
                        <div key={field.id} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={field.label}
                            onChange={(e) =>
                              handleUpdateCustomField(field.id, 'label', e.target.value)
                            }
                            placeholder="Nombre (ej: N° Cliente)"
                            className="w-36 sm:w-40 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-amber-500"
                          />
                          <input
                            type="text"
                            value={field.value}
                            onChange={(e) =>
                              handleUpdateCustomField(field.id, 'value', e.target.value)
                            }
                            placeholder="Valor"
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white outline-none focus:border-amber-500"
                          />
                          {field.value && (
                            <button
                              type="button"
                              onClick={() => handleCopy(field.value, `cf_${field.id}`)}
                              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                              title="Copiar valor"
                            >
                              {copiedKey === `cf_${field.id}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomField(field.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer shrink-0"
                            title="Quitar campo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      Puedes agregar todos los campos que necesites (ej: Sucursal, N° de cuenta, Pregunta de seguridad, Token).
                    </p>
                  )}
                </div>

                {/* 5. Notas */}
                <div>
                  <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mb-1">
                    <FileText className="w-3.5 h-3.5 text-amber-600" />
                    <span>Notas / Observaciones</span>
                  </label>
                  <textarea
                    rows={2}
                    value={cellForm.notes}
                    onChange={(e) => setCellForm({ ...cellForm, notes: e.target.value })}
                    placeholder="Detalles adicionales, pasos del trámite, vencimientos..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-amber-500 resize-none"
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-2">
                {editingCell.existingItem ? (
                  <button
                    type="button"
                    onClick={handleClearCell}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Vaciar celda</span>
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingCell(null)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs border border-amber-600 shadow-xs cursor-pointer"
                  >
                    Guardar Datos
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
