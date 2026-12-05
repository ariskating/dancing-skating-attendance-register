import { BlobPreconditionFailedError, get, put } from '@vercel/blob';

export const groups = [
  { id: 'lun-16', day: 1, venue: 'Tito', label: 'Lunedì · Turno 16:00', coaches: ['Allenatore 1', 'Allenatore 2'], names: ['Atleta 01', 'Atleta 02', 'Atleta 03', 'Atleta 04'] },
  { id: 'lun-17', day: 1, venue: 'Tito', label: 'Lunedì · Turno 17:00', coaches: ['Allenatore 1', 'Allenatore 2'], names: ['Atleta 05', 'Atleta 06', 'Atleta 07', 'Atleta 08'] },
  { id: 'mar-17', day: 2, venue: 'EUR', label: 'Martedì · Junior e avviamento', coaches: ['Allenatore 2', 'Allenatore 3'], names: ['Atleta 01', 'Atleta 04', 'Atleta 09', 'Atleta 10'] },
  { id: 'mer-16', day: 3, venue: 'Tito', label: 'Mercoledì · Turno 16:00', coaches: ['Allenatore 1', 'Allenatore 3'], names: ['Atleta 02', 'Atleta 03', 'Atleta 05', 'Atleta 11'] },
  { id: 'gio-17', day: 4, venue: 'Tito', label: 'Giovedì · Turno 17:00', coaches: ['Allenatore 1', 'Allenatore 2'], names: ['Atleta 06', 'Atleta 07', 'Atleta 08', 'Atleta 12'] },
  { id: 'ven-18', day: 5, venue: 'EUR', label: 'Venerdì · Master 18:00', coaches: ['Allenatore 2', 'Allenatore 3'], names: ['Atleta 01', 'Atleta 03', 'Atleta 09', 'Atleta 12'] },
  { id: 'sab-16', day: 6, venue: 'EUR', label: 'Sabato · Master 16:00', coaches: ['Allenatore 1', 'Allenatore 3'], names: ['Atleta 02', 'Atleta 04', 'Atleta 10', 'Atleta 11'] },
];

const privateRosterPath = 'configuration/original-roster-source.txt';

// These older subdivisions are kept in storage for historical records, but are
// not separate sessions in the current timetable.
const hiddenLegacyGroups = new Set([
  'Mercoledì — MASTER 16',
  'Mar - eur — MASTER P3 15-16',
  'Ven - eur — MASTER 18-19:30',
  'Ven - eur — MASTER P1 18',
  'Ven - eur — MASTER P2 19',
]);

function groupDay(label) {
  const normalized = label.toLocaleLowerCase('it-IT');
  if (normalized.startsWith('luned')) return 1;
  if (normalized.startsWith('mar')) return 2;
  if (normalized.startsWith('mer')) return 3;
  if (normalized.startsWith('gio')) return 4;
  if (normalized.startsWith('ven')) return 5;
  if (normalized.startsWith('sab')) return 6;
  return null;
}

function extractGroups(source) {
  const marker = source.indexOf('const GROUPS =');
  const start = source.indexOf('[', marker);
  if (marker < 0 || start < 0) throw new Error('Archivio gruppi non leggibile.');
  let depth = 0; let quoted = false; let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) { if (escaped) escaped = false; else if (character === '\\') escaped = true; else if (character === '"') quoted = false; continue; }
    if (character === '"') { quoted = true; continue; }
    if (character === '[') depth += 1;
    if (character === ']') { depth -= 1; if (depth === 0) return JSON.parse(source.slice(start, index + 1)); }
  }
  throw new Error('Archivio gruppi incompleto.');
}

const defaultStaff = ['Arianna', 'Daniela', 'Lisa', 'Sofia', 'Jamila', 'Giulia', 'Laura', 'Anya'];
const staffByGroup = {
  'Mercoledì — MASTER 15:30': ['Daniela', 'Lisa'],
  'Lunedì — TURNO 16': ['Arianna', 'Daniela', 'Sofia', 'Lisa'],
  'Lunedì — TURNO 17': ['Arianna', 'Daniela', 'Sofia', 'Jamila', 'Ania'],
  'Lunedì — TURNO 18': ['Arianna', 'Daniela', 'Fabrizio', 'Laura', 'Sofia', 'Anya'],
  'Lunedì — TURNO 19': ['Arianna', 'Daniela', 'Fabrizio', 'Laura', 'Sofia', 'Anya'],
  'Mar - eur — MASTER 16-16:30': ['Rita', 'Lisa', 'Daniela'],
  'Mar - eur — JUNIOR E MASTER AVV': ['Arianna', 'Lisa', 'Sofia', 'Anya'],
  'Mar - eur — MASTER INTERMEDIO': ['Arianna', 'Lisa', 'Sofia'],
  'Mercoledì — TURNO 17': ['Daniela', 'Sofia', 'Jamila', 'Giulia'],
  'Mercoledì — TURNO 18': ['Daniela', 'Laura', 'Sofia', 'Anya'],
  'Mercoledì — TURNO 19': ['Daniela', 'Laura', 'Sofia', 'Anya'],
  'Giovedì — TURNO 16': ['Daniela', 'Lisa'],
  'Giovedì — TURNO 17': ['Daniela', 'Lisa', 'Sofia', 'Jamila', 'Anya'],
  'Ven - eur — MASTER INTERMEDIO': ['Arianna', 'Daniela', 'Lisa'],
  'Ven - eur — JUNIOR + MASTER AVVI': ['Arianna', 'Daniela', 'Lisa', 'Sofia'],
  'Ven - eur — TRISETTIMANALI': ['Arianna', 'Sofia'],
  'Ven - eur — MASTER AVANZATE 19-19:30': ['Lisa', 'Daniela'],
};

export async function getGroups() {
  const result = await get(privateRosterPath, { access: 'private', useCache: false });
  if (!result) return groups;
  const source = await new Response(result.stream).text();
  const sourceGroups = extractGroups(source);
  const historicalResult = await get('configuration/historical-roster.json', { access: 'private', useCache: false });
  const historical = historicalResult ? await new Response(historicalResult.stream).json() : {};
  const italicMatch = source.match(/const APPELLO_CORSIVO\s*=\s*(\{[\s\S]*?\})\s*;/);
  const italicByGroup = italicMatch ? JSON.parse(italicMatch[1]) : {};
  return sourceGroups.map((group, index) => ({
    id: `roster-${index + 1}`,
    day: groupDay(group.label),
    venue: /eur/i.test(group.label) || groupDay(group.label) === 6 ? 'EUR' : 'Tito',
    label: group.label,
    coaches: groupDay(group.label) === 6 ? ['Fabrizio', 'Susanna'] : (staffByGroup[group.label] || defaultStaff),
    names: [...new Set([...group.names, ...(historical[`roster-${index + 1}`] || [])])].filter(name => !(historical.excluded?.[`roster-${index + 1}`] || []).includes(name)).sort((a, b) => a.localeCompare(b, 'it')),
    displayNames: historical.displayNames?.[`roster-${index + 1}`] || {},
    italicNames: italicByGroup[group.label] || [],
  })).filter((group) => group.day && Array.isArray(group.names) && group.names.length && !hiddenLegacyGroups.has(group.label));
}

export function sendJson(response, status, body) {
  response.status(status).setHeader('Cache-Control', 'private, no-store, max-age=0').setHeader('Content-Type', 'application/json; charset=utf-8').send(JSON.stringify(body));
}

export function assertSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return;
  const host = request.headers['x-forwarded-host'] || request.headers.host;
  const protocol = request.headers['x-forwarded-proto'] || 'https';
  const permitted = `${protocol}://${host}`;
  if (origin !== permitted && !/^http:\/\/localhost(?::\d+)?$/.test(origin)) throw new Error('Origine della richiesta non autorizzata.');
}

export function requireGroup(groupId, roster = groups) {
  if (typeof groupId !== 'string' || !/^[a-z0-9-]{2,32}$/.test(groupId)) throw new Error('Gruppo non valido.');
  const group = roster.find((item) => item.id === groupId);
  if (!group) throw new Error('Gruppo non valido.');
  return group;
}

export function requireDate(date) {
  if (typeof date !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(date)) throw new Error('Data non valida.');
  return date;
}

export async function readRecord(pathname) {
  const result = await get(pathname, { access: 'private', useCache: false });
  if (!result) return null;
  // Blob responses may use a weak HTTP ETag (W/"..."); conditional writes
  // require the equivalent strong storage ETag ("...").
  return { value: await new Response(result.stream).json(), etag: normalizeBlobEtag(result.blob.etag) };
}

export function normalizeBlobEtag(etag) { return etag.replace(/^W\//, ''); }

export async function writeRecord(pathname, value, etag) {
  try {
    return await put(pathname, JSON.stringify(value), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: Boolean(etag), ...(etag ? { ifMatch: etag } : {}) });
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError || error?.name === 'BlobPreconditionFailedError') error.code = 'CONFLICT';
    throw error;
  }
}

export async function writeAudit(value) {
  await put(`audit/${new Date().toISOString()}-${crypto.randomUUID()}.json`, JSON.stringify(value), { access: 'private', contentType: 'application/json', addRandomSuffix: false });
}
