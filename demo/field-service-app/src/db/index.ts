// PouchDB is loaded via CDN in index.html
declare const PouchDB: new (name: string) => PouchDBInstance

interface SyncHandler {
  on(event: 'change' | 'paused' | 'active' | 'denied' | 'complete' | 'error', listener: (info?: any) => void): SyncHandler
  cancel(): void
}

interface ChangesHandler {
  on(event: 'change' | 'complete' | 'error', listener: (info?: any) => void): ChangesHandler
  cancel(): void
}

interface SyncOptions {
  live?: boolean
  retry?: boolean
  heartbeat?: number | false
  timeout?: number | false
}

interface PouchDBInstance {
  allDocs(options?: { include_docs?: boolean }): Promise<{
    rows: Array<{ doc?: any; id: string; value: { rev: string } }>
  }>
  get(id: string): Promise<any>
  put(doc: any): Promise<{ ok: boolean; id: string; rev: string }>
  remove(doc: any): Promise<{ ok: boolean; id: string; rev: string }>
  sync(remote: string, options?: SyncOptions): SyncHandler
  changes(options?: { since?: string | number; live?: boolean; include_docs?: boolean }): ChangesHandler
}

// Sync state
interface SyncState {
  isActive: boolean
  isPaused: boolean
  lastSync: Date | null
  error: string | null
}

let syncHandlers: SyncHandler[] = []
let currentSyncState: SyncState = {
  isActive: false,
  isPaused: false,
  lastSync: null,
  error: null
}
let syncStateListeners: ((state: SyncState) => void)[] = []

function notifySyncStateChange() {
  syncStateListeners.forEach(listener => listener(currentSyncState))
}

export function subscribeSyncState(listener: (state: SyncState) => void): () => void {
  syncStateListeners.push(listener)
  listener(currentSyncState)
  return () => {
    syncStateListeners = syncStateListeners.filter(l => l !== listener)
  }
}

export function getSyncState(): SyncState {
  return { ...currentSyncState }
}

// Types
export interface WorkOrder {
  _id: string
  _rev?: string
  type: 'work-order'
  title: string
  description: string
  status: 'new' | 'assigned' | 'in-progress' | 'awaiting-parts' | 'complete'
  priority: 'low' | 'medium' | 'high' | 'critical'
  assignedTo: string
  dueDate: string
  location: string
  // Custom fields (from spec)
  equipmentSerialNumber?: string
  safetyChecklistCompleted?: boolean
  customerSatisfaction?: number
  // Photos - stored as base64 data URLs
  photos?: string[]
  // Service data
  checklist: {
    inspect: boolean
    diagnose: boolean
    repair: boolean
    test: boolean
    cleanup: boolean
  }
  notes: string[]
  createdAt: string
  updatedAt: string
}

export interface Equipment {
  _id: string
  _rev?: string
  type: 'equipment'
  name: string
  serialNumber: string
  manufacturer: string
  installDate: string
  lastService?: string
  location?: string
}

// Config and persona-aware database names
// Each deployment (config) gets isolated storage
type PersonaId = 'technician' | 'dispatcher' | 'manager'

const PERSONA_IDS = ['technician', 'dispatcher', 'manager']

function parsePathForDB(): { configName: string | null; personaId: PersonaId } {
  const path = window.location.pathname
  const segments = path.replace(/^\//, '').split('/').filter(Boolean)

  if (segments.length === 0) {
    return { configName: null, personaId: 'technician' }
  }

  // Check if first segment is a persona ID (old URL format - not supported)
  if (PERSONA_IDS.includes(segments[0])) {
    return { configName: null, personaId: segments[0] as PersonaId }
  }

  // First segment is config name, second is persona
  // Format: /{configName}/{personaId}/...
  const configName = segments[0]
  const personaId = (segments[1] && PERSONA_IDS.includes(segments[1]))
    ? segments[1] as PersonaId
    : 'technician'

  return { configName, personaId }
}

function getDBName(baseName: string): string {
  const { configName, personaId } = parsePathForDB()
  // Include config name for deployment isolation
  const prefix = configName ? `${configName}-${personaId}` : personaId
  return `fieldservice-${prefix}-${baseName}`
}

function getPersonaFromPath(): PersonaId {
  return parsePathForDB().personaId
}

// Initialize databases - persona-specific
let workOrdersDB: PouchDBInstance | null = null
let equipmentDB: PouchDBInstance | null = null

function getWorkOrdersDB(): PouchDBInstance {
  if (!workOrdersDB) {
    workOrdersDB = new PouchDB(getDBName('workorders'))
  }
  return workOrdersDB
}

function getEquipmentDB(): PouchDBInstance {
  if (!equipmentDB) {
    equipmentDB = new PouchDB(getDBName('equipment'))
  }
  return equipmentDB
}

// Different seed data based on persona
function getSeedWorkOrders(): Omit<WorkOrder, '_rev'>[] {
  const persona = getPersonaFromPath()
  const baseDate = new Date()

  // Common work orders - but different views per persona
  const allWorkOrders: Omit<WorkOrder, '_rev'>[] = [
    {
      _id: 'wo-001',
      type: 'work-order',
      title: 'HVAC Unit Maintenance',
      description: 'Annual preventive maintenance for rooftop HVAC unit',
      status: 'assigned',
      priority: 'medium',
      assignedTo: 'John Smith',
      dueDate: new Date(baseDate.getTime() + 86400000).toISOString().split('T')[0],
      location: '123 Main St, Building A',
      equipmentSerialNumber: 'HVAC-2023-001',
      safetyChecklistCompleted: false,
      checklist: { inspect: false, diagnose: false, repair: false, test: false, cleanup: false },
      notes: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      _id: 'wo-002',
      type: 'work-order',
      title: 'Emergency Cooling Repair',
      description: 'Server room AC not cooling. Temperature rising.',
      status: 'in-progress',
      priority: 'critical',
      assignedTo: 'John Smith',
      dueDate: baseDate.toISOString().split('T')[0],
      location: '456 Tech Park, Data Center',
      equipmentSerialNumber: 'AC-DC-2022-045',
      safetyChecklistCompleted: false,
      checklist: { inspect: true, diagnose: true, repair: false, test: false, cleanup: false },
      notes: ['Compressor making unusual noise', 'Refrigerant levels low'],
      createdAt: new Date(baseDate.getTime() - 3600000).toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      _id: 'wo-003',
      type: 'work-order',
      title: 'Generator Inspection',
      description: 'Quarterly inspection of backup generator',
      status: 'new',
      priority: 'low',
      assignedTo: '',
      dueDate: new Date(baseDate.getTime() + 604800000).toISOString().split('T')[0],
      location: '789 Industrial Ave',
      equipmentSerialNumber: 'GEN-2021-012',
      safetyChecklistCompleted: false,
      checklist: { inspect: false, diagnose: false, repair: false, test: false, cleanup: false },
      notes: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      _id: 'wo-004',
      type: 'work-order',
      title: 'Elevator Service Call',
      description: 'Elevator stuck on 3rd floor. Passengers evacuated.',
      status: 'awaiting-parts',
      priority: 'high',
      assignedTo: 'Maria Garcia',
      dueDate: baseDate.toISOString().split('T')[0],
      location: '321 Commerce Blvd, Tower B',
      equipmentSerialNumber: 'ELEV-2019-003',
      safetyChecklistCompleted: true,
      checklist: { inspect: true, diagnose: true, repair: false, test: false, cleanup: false },
      notes: ['Motor controller failure', 'Part ordered: MC-4500X'],
      createdAt: new Date(baseDate.getTime() - 86400000).toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      _id: 'wo-005',
      type: 'work-order',
      title: 'Fire Alarm Inspection',
      description: 'Annual fire alarm system inspection',
      status: 'complete',
      priority: 'high',
      assignedTo: 'Sarah Johnson',
      dueDate: new Date(baseDate.getTime() - 172800000).toISOString().split('T')[0],
      location: '555 Office Park, Building C',
      equipmentSerialNumber: 'FIRE-2020-008',
      safetyChecklistCompleted: true,
      customerSatisfaction: 5,
      checklist: { inspect: true, diagnose: true, repair: true, test: true, cleanup: true },
      notes: ['All systems functional', 'Replaced battery in panel'],
      createdAt: new Date(baseDate.getTime() - 259200000).toISOString(),
      updatedAt: new Date(baseDate.getTime() - 172800000).toISOString()
    }
  ]

  // Filter based on persona role
  switch (persona) {
    case 'technician':
      // Technicians see work orders assigned to them (John Smith)
      return allWorkOrders.filter(wo => wo.assignedTo === 'John Smith')
    case 'dispatcher':
      // Dispatchers see unassigned and active work orders
      return allWorkOrders.filter(wo => wo.status !== 'complete')
    case 'manager':
      // Managers see all work orders for reporting
      return allWorkOrders
  }
}

const SEED_EQUIPMENT: Omit<Equipment, '_rev'>[] = [
  {
    _id: 'eq-001',
    type: 'equipment',
    name: 'Rooftop HVAC Unit',
    serialNumber: 'HVAC-2023-001',
    manufacturer: 'Carrier',
    installDate: '2023-01-15',
    lastService: '2023-06-15',
    location: '123 Main St, Building A'
  },
  {
    _id: 'eq-002',
    type: 'equipment',
    name: 'Data Center AC',
    serialNumber: 'AC-DC-2022-045',
    manufacturer: 'Liebert',
    installDate: '2022-03-20',
    lastService: '2023-09-01',
    location: '456 Tech Park, Data Center'
  },
  {
    _id: 'eq-003',
    type: 'equipment',
    name: 'Backup Generator',
    serialNumber: 'GEN-2021-012',
    manufacturer: 'Caterpillar',
    installDate: '2021-08-10',
    lastService: '2023-08-10',
    location: '789 Industrial Ave'
  },
  {
    _id: 'eq-004',
    type: 'equipment',
    name: 'Passenger Elevator',
    serialNumber: 'ELEV-2019-003',
    manufacturer: 'Otis',
    installDate: '2019-02-28',
    lastService: '2023-07-15',
    location: '321 Commerce Blvd, Tower B'
  }
]

// Initialize with seed data
export async function initializeDB() {
  const { configName, personaId } = parsePathForDB()
  console.log('🔵 DB INIT:')
  console.log('  - URL path:', window.location.pathname)
  console.log('  - configName:', configName)
  console.log('  - personaId:', personaId)
  console.log('  - workorders DB:', getDBName('workorders'))
  console.log('  - equipment DB:', getDBName('equipment'))

  try {
    const db = getWorkOrdersDB()
    const existingWorkOrders = await db.allDocs()

    if (existingWorkOrders.rows.length === 0) {
      const seedData = getSeedWorkOrders()
      for (const wo of seedData) {
        await db.put(wo)
      }
      console.log(`Seeded ${seedData.length} work orders for ${personaId}`)
    }

    const eqDb = getEquipmentDB()
    const existingEquipment = await eqDb.allDocs()
    if (existingEquipment.rows.length === 0) {
      for (const eq of SEED_EQUIPMENT) {
        await eqDb.put(eq)
      }
      console.log('Seeded equipment')
    }

    // Start listening for local database changes (for real-time UI updates)
    startLocalChangesListeners()
  } catch (error) {
    console.error('Error initializing DB:', error)
  }
}

// Work Order Operations
export async function getWorkOrders(): Promise<WorkOrder[]> {
  const db = getWorkOrdersDB()
  const result = await db.allDocs({ include_docs: true })
  return result.rows
    .map((row: { doc?: WorkOrder }) => row.doc!)
    .filter((doc: WorkOrder) => doc && doc.type === 'work-order')
}

export async function getWorkOrder(id: string): Promise<WorkOrder | null> {
  try {
    const db = getWorkOrdersDB()
    return await db.get(id) as WorkOrder
  } catch {
    return null
  }
}

export async function saveWorkOrder(workOrder: WorkOrder): Promise<WorkOrder> {
  workOrder.updatedAt = new Date().toISOString()
  const db = getWorkOrdersDB()
  const response = await db.put(workOrder)
  return { ...workOrder, _rev: response.rev }
}

export async function updateWorkOrder(workOrder: WorkOrder): Promise<WorkOrder> {
  return saveWorkOrder(workOrder)
}

export async function createWorkOrder(data: Omit<WorkOrder, '_id' | '_rev' | 'type' | 'createdAt' | 'updatedAt'>): Promise<WorkOrder> {
  const now = new Date().toISOString()
  const id = `wo-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`

  const workOrder: WorkOrder = {
    _id: id,
    type: 'work-order',
    ...data,
    checklist: data.checklist || {
      inspect: false,
      diagnose: false,
      repair: false,
      test: false,
      cleanup: false
    },
    notes: data.notes || [],
    createdAt: now,
    updatedAt: now
  }

  const db = getWorkOrdersDB()
  const response = await db.put(workOrder)
  return { ...workOrder, _rev: response.rev }
}

// Equipment Operations
export async function getEquipment(): Promise<Equipment[]> {
  const db = getEquipmentDB()
  const result = await db.allDocs({ include_docs: true })
  return result.rows
    .map((row: { doc?: Equipment }) => row.doc!)
    .filter((doc: Equipment) => doc && doc.type === 'equipment')
}

export async function getEquipmentBySerial(serialNumber: string): Promise<Equipment | null> {
  const all = await getEquipment()
  return all.find(eq => eq.serialNumber === serialNumber) || null
}

// Data change listeners - for UI refresh on sync
let dataChangeListeners: (() => void)[] = []
let changesHandlers: ChangesHandler[] = []

export function subscribeToDataChanges(listener: () => void): () => void {
  dataChangeListeners.push(listener)
  console.log(`📌 Subscribed to data changes. Total listeners: ${dataChangeListeners.length}`)
  return () => {
    dataChangeListeners = dataChangeListeners.filter(l => l !== listener)
    console.log(`📌 Unsubscribed from data changes. Total listeners: ${dataChangeListeners.length}`)
  }
}

function notifyDataChange() {
  console.log('🔔 notifyDataChange: notifying', dataChangeListeners.length, 'listeners')
  dataChangeListeners.forEach(listener => {
    try {
      listener()
    } catch (e) {
      console.error('Error in data change listener:', e)
    }
  })
}

// Set up local changes listener to detect ALL changes (from sync or local edits)
// Uses PouchDB's changes() API: db.changes().on('change', ...)
function setupLocalChangesListener(db: PouchDBInstance, dbName: string) {
  console.log(`🎯 Setting up changes() listener for ${dbName}...`)

  const changes = db.changes({
    since: 'now',
    live: true,
    include_docs: true  // Include docs to see what changed
  })

  changes.on('change', (change) => {
    console.log(`📥 DB CHANGE in ${dbName}:`, change.id, change.doc?.title || '')
    notifyDataChange()
  })

  changes.on('error', (err) => {
    console.error(`❌ Changes listener error for ${dbName}:`, err)
  })

  changesHandlers.push(changes)
  console.log(`✅ changes() listener ACTIVE for ${dbName} - will detect sync updates`)
}

// Start watching local databases for changes
export function startLocalChangesListeners() {
  // Cancel any existing listeners
  changesHandlers.forEach(h => {
    try { h.cancel() } catch (e) { /* ignore */ }
  })
  changesHandlers = []

  // Set up listeners for both databases
  setupLocalChangesListener(getWorkOrdersDB(), 'workorders')
  setupLocalChangesListener(getEquipmentDB(), 'equipment')
}

// Create remote database if it doesn't exist
// Uses admin credentials for database creation (required by CouchDB 3.x)
// Also sets security to allow public access (security is handled by Tailscale VPN)
async function ensureRemoteDBExists(remoteUrl: string, syncUrl: string): Promise<boolean> {
  try {
    // Extract database name from URL
    const dbName = remoteUrl.split('/').pop()
    console.log(`Ensuring remote DB exists: ${dbName}`)

    // Build database URL and auth header
    // Default credentials: admin/password (configured in sync-server install)
    const dbUrl = `${syncUrl}/${dbName}`
    const authHeader = 'Basic ' + btoa('admin:password')

    // Try to create the database (will succeed if doesn't exist, or return 412 if exists)
    const response = await fetch(dbUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': authHeader
      }
    })

    if (response.ok) {
      console.log(`Created remote database: ${dbName}`)
      // Set security to allow public access
      // This allows anonymous read/write - security is handled by Tailscale VPN
      const securityResponse = await fetch(`${dbUrl}/_security`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': authHeader
        },
        body: JSON.stringify({
          admins: { names: [], roles: [] },
          members: { names: [], roles: [] }
        })
      })
      if (securityResponse.ok) {
        console.log(`Set public access for database: ${dbName}`)
      }
    } else if (response.status === 412) {
      console.log(`Remote database already exists: ${dbName}`)
    } else {
      console.warn(`Could not create remote database: ${response.status}`)
      return false
    }
    return true
  } catch (err) {
    console.error('Error creating remote database:', err)
    return false
  }
}

// Sync Functions
async function setupSyncForDB(localDB: PouchDBInstance, remoteUrl: string, dbName: string, syncUrl: string) {
  console.log(`Setting up sync for ${dbName} to ${remoteUrl}`)

  // Ensure remote database exists first
  const dbExists = await ensureRemoteDBExists(remoteUrl, syncUrl)
  if (!dbExists) {
    console.warn(`Could not ensure remote DB exists, sync may fail`)
  }

  const sync = localDB.sync(remoteUrl, {
    live: true,
    retry: true,
    // Keep connection alive for detecting remote changes
    heartbeat: 10000,  // Send heartbeat every 10 seconds
    timeout: 30000     // 30 second timeout before reconnecting
  })

  sync.on('change', (info) => {
    const direction = info.direction // 'push' or 'pull'
    const docsChanged = info.change?.docs?.length || 0
    console.log(`🔄 Sync ${direction} for ${dbName}: ${docsChanged} docs`, info)

    currentSyncState = {
      ...currentSyncState,
      lastSync: new Date(),
      error: null
    }
    notifySyncStateChange()

    // Always notify on change events (both push and pull)
    // The UI components will refresh their data from PouchDB
    console.log(`🔄 Triggering UI refresh for ${direction} sync`)
    notifyDataChange()
  })

  sync.on('paused', () => {
    console.log(`Sync paused for ${dbName}`)
    currentSyncState = {
      ...currentSyncState,
      isPaused: true,
      // Set lastSync when paused (means sync completed successfully, even if no changes)
      lastSync: currentSyncState.lastSync || new Date()
    }
    notifySyncStateChange()
  })

  sync.on('active', () => {
    console.log(`Sync active for ${dbName}`)
    currentSyncState = {
      ...currentSyncState,
      isActive: true,
      isPaused: false,
      error: null
    }
    notifySyncStateChange()
  })

  sync.on('error', (err) => {
    console.error(`Sync error for ${dbName}:`, err)
    currentSyncState = {
      ...currentSyncState,
      error: err?.message || 'Sync error'
    }
    notifySyncStateChange()
  })

  syncHandlers.push(sync)
  return sync
}

export async function setupSync(syncUrl: string): Promise<void> {
  // Cancel existing sync handlers
  stopSync()

  if (!syncUrl) {
    console.log('No sync URL provided, skipping sync setup')
    return
  }

  const { configName, personaId } = parsePathForDB()
  const dbPrefix = configName ? `${configName}-${personaId}` : personaId

  console.log('🔵 SYNC SETUP:')
  console.log('  - syncUrl:', syncUrl)
  console.log('  - configName:', configName)
  console.log('  - personaId:', personaId)
  console.log('  - dbPrefix:', dbPrefix)

  // Set up sync for each database
  const workOrdersRemote = `${syncUrl}/fieldservice-${dbPrefix}-workorders`
  const equipmentRemote = `${syncUrl}/fieldservice-${dbPrefix}-equipment`

  currentSyncState = {
    isActive: true,
    isPaused: false,
    lastSync: null,
    error: null
  }
  notifySyncStateChange()

  await setupSyncForDB(getWorkOrdersDB(), workOrdersRemote, 'workorders', syncUrl)
  await setupSyncForDB(getEquipmentDB(), equipmentRemote, 'equipment', syncUrl)

  console.log(`Sync started with ${syncUrl}`)
}

// Polling interval for checking remote changes (fallback when live sync doesn't detect changes)
let pollInterval: ReturnType<typeof setInterval> | null = null
const POLL_INTERVAL_MS = 3000 // Check every 3 seconds

export function stopSync(): void {
  // Stop polling
  if (pollInterval) {
    clearInterval(pollInterval)
    pollInterval = null
  }

  syncHandlers.forEach(handler => {
    try {
      handler.cancel()
    } catch (e) {
      console.warn('Error cancelling sync:', e)
    }
  })
  syncHandlers = []

  currentSyncState = {
    isActive: false,
    isPaused: false,
    lastSync: currentSyncState.lastSync,
    error: null
  }
  notifySyncStateChange()

  console.log('Sync stopped')
}

// Start polling for changes (fallback mechanism)
function startPolling() {
  if (pollInterval) return // Already polling

  console.log(`Starting sync polling every ${POLL_INTERVAL_MS / 1000}s`)
  pollInterval = setInterval(() => {
    // Just notify listeners to refresh - they'll fetch from PouchDB which has synced data
    console.log('Polling: triggering data refresh')
    notifyDataChange()
  }, POLL_INTERVAL_MS)
}

export function isSyncEnabled(): boolean {
  return syncHandlers.length > 0
}
