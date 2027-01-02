import {initializeApp} from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {isNativeCapacitorApp} from './otaUpdater';
import type {
  AttendanceLog,
  ChecklistRun,
  FieldCapture,
  Project,
  TeamMember,
  TeamRole,
  Teamspace,
  VerificationLedgerEntry,
} from '../types/geocam';

const app = initializeApp(firebaseConfig);
const databaseId =
  (firebaseConfig as {firestoreDatabaseId?: string}).firestoreDatabaseId ||
  'ai-studio-8d5bdf57-f0d6-4f78-9c53-f24bcef8e23b';

export const db = getFirestore(app, databaseId);
export const auth = getAuth(app);

// Clean standard Google Auth Provider for login (no extra Workspace scopes that trigger OAuth 400 on mobile/external domains)
const basicGoogleProvider = new GoogleAuthProvider();
basicGoogleProvider.setCustomParameters({prompt: 'select_account'});

// Optional Drive Auth Provider (only requested when explicitly connecting Google Drive backup)
const driveGoogleProvider = new GoogleAuthProvider();
driveGoogleProvider.addScope('https://www.googleapis.com/auth/drive.file');
driveGoogleProvider.setCustomParameters({prompt: 'select_account'});

// In-memory Drive access token cache (NEVER persisted to localStorage or sessionStorage)
let isSigningIn = false;
let cachedDriveAccessToken: string | null = null;
let redirectResultChecked = false;

export const getDriveAccessToken = (): string | null => cachedDriveAccessToken;

function mapFirebaseAuthError(err: unknown): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as {code?: string}).code || '')
      : '';
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'tu dominio';
    return new Error(
      `El dominio "${host}" aún no está autorizado en Firebase Console (Authentication → Settings → Authorized domains). Agrégalo o entra en Modo Local.`,
    );
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error('Inicio de sesión cancelado.');
  }
  if (err instanceof Error) return err;
  return new Error('No se pudo iniciar sesión con Google.');
}

export const initGeoCamAuth = (
  onAuthChange: (user: User | null, driveToken: string | null) => void,
  onAuthError?: (message: string) => void,
) => {
  if (!redirectResultChecked) {
    redirectResultChecked = true;
    getRedirectResult(auth)
      .then((result) => {
        if (result) {
          const credential = GoogleAuthProvider.credentialFromResult(result);
          if (credential?.accessToken) {
            cachedDriveAccessToken = credential.accessToken;
          }
          onAuthChange(result.user, cachedDriveAccessToken);
        }
      })
      .catch((err) => {
        const mapped = mapFirebaseAuthError(err);
        console.warn('Redirect sign-in error:', err);
        onAuthError?.(mapped.message);
      });
  }

  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedDriveAccessToken = null;
      onAuthChange(null, null);
      return;
    }
    if (!isSigningIn) {
      onAuthChange(user, cachedDriveAccessToken);
    }
  });
};

export const signInWithGoogleWorkspace = async (
  includeDriveScope = false,
): Promise<{
  user: User | null;
  accessToken: string | null;
  redirecting?: boolean;
}> => {
  const activeProvider = includeDriveScope ? driveGoogleProvider : basicGoogleProvider;

  // Inside Android Capacitor WebView, window.open popups lose window.opener and fail with
  // "The requested action is invalid." on /__/auth/handler. Use redirect flow natively.
  if (isNativeCapacitorApp()) {
    try {
      await signInWithRedirect(auth, activeProvider);
      return {user: null, accessToken: null, redirecting: true};
    } catch (err) {
      throw mapFirebaseAuthError(err);
    }
  }

  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, activeProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken && includeDriveScope) {
      cachedDriveAccessToken = credential.accessToken;
    }
    return {user: result.user, accessToken: cachedDriveAccessToken};
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as {code?: string}).code || '')
        : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      try {
        await signInWithRedirect(auth, activeProvider);
        return {user: null, accessToken: null, redirecting: true};
      } catch (redirectErr) {
        throw mapFirebaseAuthError(redirectErr);
      }
    }
    throw mapFirebaseAuthError(err);
  } finally {
    isSigningIn = false;
  }
};

export const signOutGeoCam = async (): Promise<void> => {
  cachedDriveAccessToken = null;
  await auth.signOut();
};

// Startup Firestore Connection Test (required by Firebase skill)
export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('GeoCam Firestore configuration check: the client is offline.');
      return false;
    }
    return true;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function makeInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

// --- User Profile & Bootstrap ---
export async function ensureUserProfileAndTeam(user: User): Promise<{
  team: Teamspace;
  teamIds: string[];
}> {
  const userPath = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);

    if (snap.exists()) {
      const data = snap.data();
      const activeTeamId = typeof data.activeTeamId === 'string' ? data.activeTeamId : '';
      const teamIds: string[] = Array.isArray(data.teamIds) ? data.teamIds : [];
      if (activeTeamId) {
        const teamSnap = await getDoc(doc(db, 'teams', activeTeamId));
        if (teamSnap.exists()) {
          return {
            team: teamSnap.data() as Teamspace,
            teamIds: teamIds.length > 0 ? teamIds : [activeTeamId],
          };
        }
      }
    }

    // Create personal default Teamspace + Owner Member + Invite Code + First Project atomically
    const teamId = makeSafeId('team');
    const projectId = makeSafeId('proj');
    const inviteCode = makeInviteCode();
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Usuario GeoCam').slice(0, 120);
    const teamName = `Equipo de ${displayName.split(' ')[0]}`.slice(0, 100);

    const batch = writeBatch(db);
    batch.set(doc(db, 'teams', teamId), {
      id: teamId,
      name: teamName,
      ownerId: user.uid,
      inviteCode,
      cameraOnlyStrict: false,
      companyName: displayName.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'teams', teamId, 'members', user.uid), {
      uid: user.uid,
      teamId,
      displayName,
      email: (user.email || '').trim().toLowerCase().slice(0, 200),
      role: 'owner',
      joinedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'teamInvites', inviteCode), {
      inviteCode,
      teamId,
      teamName,
      ownerId: user.uid,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'teams', teamId, 'projects', projectId), {
      id: projectId,
      teamId,
      name: 'Proyecto General',
      codePrefix: 'GEN',
      clientName: 'Operación Campo',
      status: 'active',
      cameraOnlyStrict: false,
      webhookUrl: '',
      kmlLayersCount: 0,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (snap.exists()) {
      const existingIds: string[] = Array.isArray(snap.data().teamIds) ? snap.data().teamIds : [];
      const nextIds = Array.from(new Set([...existingIds, teamId])).slice(0, 20);
      batch.update(userRef, {
        displayName,
        photoUrl: (user.photoURL || '').slice(0, 600),
        activeTeamId: teamId,
        teamIds: nextIds,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(userRef, {
        uid: user.uid,
        displayName,
        email: (user.email || '').slice(0, 200),
        photoUrl: (user.photoURL || '').slice(0, 600),
        activeTeamId: teamId,
        teamIds: [teamId],
        language: 'es',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    return {
      team: {
        id: teamId,
        name: teamName,
        ownerId: user.uid,
        inviteCode,
        cameraOnlyStrict: false,
        companyName: displayName,
      },
      teamIds: [teamId],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function createNewTeamspace(user: User, teamNameRaw: string, companyNameRaw = ''): Promise<Teamspace> {
  const teamId = makeSafeId('team');
  const projectId = makeSafeId('proj');
  const inviteCode = makeInviteCode();
  const teamName = teamNameRaw.trim().slice(0, 100) || 'Nuevo Equipo';
  const companyName = companyNameRaw.trim().slice(0, 120);
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Usuario').slice(0, 120);

  try {
    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);
    const existingIds: string[] = userSnap.exists() && Array.isArray(userSnap.data().teamIds) ? userSnap.data().teamIds : [];
    const nextIds = Array.from(new Set([...existingIds, teamId])).slice(0, 20);

    const batch = writeBatch(db);
    batch.set(doc(db, 'teams', teamId), {
      id: teamId,
      name: teamName,
      ownerId: user.uid,
      inviteCode,
      cameraOnlyStrict: false,
      companyName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'teams', teamId, 'members', user.uid), {
      uid: user.uid,
      teamId,
      displayName,
      email: (user.email || '').trim().toLowerCase().slice(0, 200),
      role: 'owner',
      joinedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'teamInvites', inviteCode), {
      inviteCode,
      teamId,
      teamName,
      ownerId: user.uid,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'teams', teamId, 'projects', projectId), {
      id: projectId,
      teamId,
      name: 'Obra Principal',
      codePrefix: 'OBRA1',
      clientName: companyName || teamName,
      status: 'active',
      cameraOnlyStrict: false,
      webhookUrl: '',
      kmlLayersCount: 0,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(userRef, {
      activeTeamId: teamId,
      teamIds: nextIds,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return {
      id: teamId,
      name: teamName,
      ownerId: user.uid,
      inviteCode,
      cameraOnlyStrict: false,
      companyName,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `teams/${teamId}`);
  }
}

export async function joinTeamByInviteCode(user: User, rawCode: string): Promise<Teamspace | null> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 6 || code.length > 16) return null;

  try {
    const inviteSnap = await getDoc(doc(db, 'teamInvites', code));
    if (!inviteSnap.exists()) return null;
    const {teamId} = inviteSnap.data() as {teamId: string};
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Técnico').slice(0, 120);

    const memberRef = doc(db, 'teams', teamId, 'members', user.uid);
    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) {
      await setDoc(memberRef, {
        uid: user.uid,
        teamId,
        displayName,
        email: (user.email || '').trim().toLowerCase().slice(0, 200),
        role: 'field_tech',
        joinedAt: serverTimestamp(),
      });
    } else if (!memberSnap.data().email && user.email) {
      await updateDoc(memberRef, {
        email: user.email.trim().toLowerCase().slice(0, 200),
      }).catch(() => {});
    }

    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);
    const existingIds: string[] = userSnap.exists() && Array.isArray(userSnap.data().teamIds) ? userSnap.data().teamIds : [];
    const nextIds = Array.from(new Set([...existingIds, teamId])).slice(0, 20);
    await updateDoc(userRef, {
      activeTeamId: teamId,
      teamIds: nextIds,
      updatedAt: serverTimestamp(),
    });

    const teamSnap = await getDoc(doc(db, 'teams', teamId));
    return teamSnap.exists() ? (teamSnap.data() as Teamspace) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `teamInvites/${code}`);
  }
}

export async function loadUserTeams(teamIds: string[]): Promise<Teamspace[]> {
  const out: Teamspace[] = [];
  for (const id of teamIds.slice(0, 10)) {
    try {
      const snap = await getDoc(doc(db, 'teams', id));
      if (snap.exists()) out.push(snap.data() as Teamspace);
    } catch {
      // Skip inaccessible/removed teams
    }
  }
  return out;
}

export async function switchActiveTeam(uid: string, teamId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeTeamId: teamId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateTeamSettings(
  teamId: string,
  updates: {name?: string; cameraOnlyStrict?: boolean; companyName?: string; inviteCode?: string},
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
    const cleanName = typeof updates.name === 'string' ? updates.name.trim().slice(0, 100) : undefined;
    if (cleanName) payload.name = cleanName;
    if (typeof updates.cameraOnlyStrict === 'boolean') payload.cameraOnlyStrict = updates.cameraOnlyStrict;
    if (typeof updates.companyName === 'string') payload.companyName = updates.companyName.trim().slice(0, 120);
    await updateDoc(doc(db, 'teams', teamId), payload);

    if (cleanName && updates.inviteCode) {
      try {
        await updateDoc(doc(db, 'teamInvites', updates.inviteCode), {teamName: cleanName});
      } catch {
        // Non-blocking if legacy invite document is missing
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `teams/${teamId}`);
  }
}

// --- Team Subcollections Loaders ---
export async function loadTeamWorkspaceData(teamId: string): Promise<{
  members: TeamMember[];
  projects: Project[];
  captures: FieldCapture[];
  attendance: AttendanceLog[];
  checklists: ChecklistRun[];
}> {
  try {
    const [membersSnap, projectsSnap, capturesSnap, checklistsSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'teams', teamId, 'members'), limit(50))),
        getDocs(query(collection(db, 'teams', teamId, 'projects'), limit(50))),
        getDocs(
          query(
            collection(db, 'teams', teamId, 'captures'),
            orderBy('createdAt', 'desc'),
            limit(100),
          ),
        ),
        getDocs(
          query(
            collection(db, 'teams', teamId, 'checklists'),
            orderBy('createdAt', 'desc'),
            limit(50),
          ),
        ),
      ]);

    const members = membersSnap.docs.map((d) => d.data() as TeamMember);
    const currentUser = auth.currentUser;
    const myMember = members.find((m) => m.uid === currentUser?.uid);
    if (currentUser && myMember && !myMember.email && currentUser.email) {
      const normalizedEmail = currentUser.email.trim().toLowerCase().slice(0, 200);
      myMember.email = normalizedEmail;
      updateDoc(doc(db, 'teams', teamId, 'members', currentUser.uid), {
        email: normalizedEmail,
      }).catch(() => {});
    }
    const isManagerOrAdmin =
      myMember?.role === 'owner' ||
      myMember?.role === 'admin' ||
      currentUser?.email?.toLowerCase() === 'faver1393@gmail.com';

    let attendance: AttendanceLog[] = [];
    if (currentUser) {
      const attendanceSnap = isManagerOrAdmin
        ? await getDocs(
            query(
              collection(db, 'teams', teamId, 'attendance'),
              orderBy('createdAt', 'desc'),
              limit(150),
            ),
          )
        : await getDocs(
            query(
              collection(db, 'teams', teamId, 'attendance'),
              where('userId', '==', currentUser.uid),
              limit(100),
            ),
          );
      attendance = attendanceSnap.docs
        .map((d) => d.data() as AttendanceLog)
        .sort(
          (a, b) =>
            new Date(b.timestampIso || 0).getTime() - new Date(a.timestampIso || 0).getTime(),
        );
    }

    const projects = projectsSnap.docs.map((d) => d.data() as Project);
    const captures = capturesSnap.docs.map((d) => ({
      ...(d.data() as FieldCapture),
      syncStatus: 'synced' as const,
    }));
    const checklists = checklistsSnap.docs.map((d) => parseChecklistRunDoc(d.data()));

    return {members, projects, captures, attendance, checklists};
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `teams/${teamId}`);
  }
}

function parseChecklistRunDoc(raw: Record<string, any>): ChecklistRun {
  let steps = [];
  let meta: {
    gpsAddress?: string;
    postalCode?: string;
    plusCode?: string;
    lat?: number;
    lng?: number;
    submittedAtIso?: string;
    submittedByName?: string;
    reviewNote?: string;
  } = {};
  try {
    const parsed = raw.stepsJson ? JSON.parse(raw.stepsJson) : [];
    if (Array.isArray(parsed)) {
      steps = parsed;
    } else if (parsed && Array.isArray(parsed.steps)) {
      steps = parsed.steps;
      meta = parsed.meta || {};
    }
  } catch {
    steps = [];
  }
  return {
    id: raw.id,
    teamId: raw.teamId,
    projectId: raw.projectId,
    title: raw.title,
    locationName: raw.locationName || '',
    gpsAddress: meta.gpsAddress || '',
    postalCode: meta.postalCode || '',
    plusCode: meta.plusCode || '',
    lat: typeof meta.lat === 'number' ? meta.lat : undefined,
    lng: typeof meta.lng === 'number' ? meta.lng : undefined,
    description: raw.description || '',
    authorId: raw.authorId,
    authorName: raw.authorName,
    assigneeId: raw.assigneeId || '',
    assigneeName: raw.assigneeName || '',
    status: raw.status || 'in_progress',
    completedSteps: typeof raw.completedSteps === 'number' ? raw.completedSteps : 0,
    totalSteps: typeof raw.totalSteps === 'number' ? raw.totalSteps : Math.max(1, steps.length),
    steps,
    createdAtIso: raw.createdAt?.toDate ? raw.createdAt.toDate().toISOString() : undefined,
    updatedAtIso: raw.updatedAt?.toDate ? raw.updatedAt.toDate().toISOString() : undefined,
    submittedAtIso: meta.submittedAtIso || undefined,
    submittedByName: meta.submittedByName || undefined,
    reviewNote: meta.reviewNote || undefined,
  } as ChecklistRun;
}

export function subscribeTeamChecklists(
  teamId: string,
  onData: (checklists: ChecklistRun[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'teams', teamId, 'checklists'),
    orderBy('createdAt', 'desc'),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const runs = snap.docs.map((d) => parseChecklistRunDoc(d.data()));
      onData(runs);
    },
    (err) => {
      console.error('Checklist real-time sync error:', err);
      onError?.(err);
    },
  );
}

export async function createProjectDoc(
  teamId: string,
  createdBy: string,
  input: {name: string; codePrefix: string; clientName?: string; cameraOnlyStrict?: boolean; webhookUrl?: string},
): Promise<Project> {
  const id = makeSafeId('proj');
  const codePrefix =
    input.codePrefix
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 24) || 'PRJ';
  const docData = {
    id,
    teamId,
    name: input.name.trim().slice(0, 120),
    codePrefix,
    clientName: (input.clientName || '').trim().slice(0, 120),
    status: 'active' as const,
    cameraOnlyStrict: Boolean(input.cameraOnlyStrict),
    webhookUrl: (input.webhookUrl || '').trim().slice(0, 500),
    kmlLayersCount: 0,
    createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'teams', teamId, 'projects', id), docData);
    return {
      id,
      teamId,
      name: docData.name,
      codePrefix: docData.codePrefix,
      clientName: docData.clientName,
      status: 'active',
      cameraOnlyStrict: docData.cameraOnlyStrict,
      webhookUrl: docData.webhookUrl,
      kmlLayersCount: 0,
      createdBy,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `teams/${teamId}/projects/${id}`);
  }
}

export async function updateProjectDoc(
  teamId: string,
  projectId: string,
  updates: Partial<Pick<Project, 'name' | 'codePrefix' | 'clientName' | 'status' | 'cameraOnlyStrict' | 'webhookUrl' | 'kmlLayersCount'>>,
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
    if (updates.name !== undefined) payload.name = updates.name.trim().slice(0, 120);
    if (updates.codePrefix !== undefined)
      payload.codePrefix = updates.codePrefix.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24) || 'PRJ';
    if (updates.clientName !== undefined) payload.clientName = updates.clientName.trim().slice(0, 120);
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.cameraOnlyStrict !== undefined) payload.cameraOnlyStrict = updates.cameraOnlyStrict;
    if (updates.webhookUrl !== undefined) payload.webhookUrl = updates.webhookUrl.trim().slice(0, 500);
    if (updates.kmlLayersCount !== undefined) payload.kmlLayersCount = updates.kmlLayersCount;
    await updateDoc(doc(db, 'teams', teamId, 'projects', projectId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `teams/${teamId}/projects/${projectId}`);
  }
}

export async function updateMemberRole(teamId: string, memberId: string, role: TeamRole): Promise<void> {
  try {
    await updateDoc(doc(db, 'teams', teamId, 'members', memberId), {role});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `teams/${teamId}/members/${memberId}`);
  }
}

export async function saveCaptureAndLedger(capture: FieldCapture): Promise<void> {
  const path = `teams/${capture.teamId}/captures/${capture.id}`;
  try {
    const batch = writeBatch(db);
    const capturePayload: Record<string, unknown> = {
      id: capture.id,
      teamId: capture.teamId,
      projectId: capture.projectId,
      projectName: capture.projectName.slice(0, 120),
      authorId: capture.authorId,
      authorName: capture.authorName.slice(0, 120),
      mediaType: capture.mediaType,
      source: capture.source,
      fileName: capture.fileName.slice(0, 180),
      photoCode: capture.photoCode,
      sha256: capture.sha256.slice(0, 64),
      capturedAtIso: capture.capturedAtIso.slice(0, 40),
      networkTimeIso: (capture.networkTimeIso || capture.capturedAtIso).slice(0, 40),
      clockDriftSec: typeof capture.clockDriftSec === 'number' ? capture.clockDriftSec : 0,
      address: (capture.address || '').slice(0, 300),
      weather: (capture.weather || '').slice(0, 80),
      notes: (capture.notes || '').slice(0, 1000),
      tags: (capture.tags || []).slice(0, 12).map((t) => t.slice(0, 48)),
      templateId: (capture.templateId || 'time_location').slice(0, 64),
      templateName: (capture.templateName || 'Hora y Ubicación').slice(0, 80),
      checklistTitle: (capture.checklistTitle || '').slice(0, 120),
      checklistStep: (capture.checklistStep || '').slice(0, 160),
      thumbnailDataUrl: (capture.thumbnailDataUrl || '').slice(0, 239000),
      driveFileUrl: (capture.driveFileUrl || '').slice(0, 500),
      aiVerdict: (capture.aiVerdict || '').slice(0, 40),
      aiSummary: (capture.aiSummary || '').slice(0, 600),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof capture.lat === 'number' && Number.isFinite(capture.lat)) capturePayload.lat = capture.lat;
    if (typeof capture.lng === 'number' && Number.isFinite(capture.lng)) capturePayload.lng = capture.lng;
    if (typeof capture.accuracyM === 'number' && Number.isFinite(capture.accuracyM))
      capturePayload.accuracyM = capture.accuracyM;
    if (typeof capture.altitudeM === 'number' && Number.isFinite(capture.altitudeM))
      capturePayload.altitudeM = capture.altitudeM;
    if (typeof capture.azimuthDeg === 'number' && Number.isFinite(capture.azimuthDeg))
      capturePayload.azimuthDeg = capture.azimuthDeg;

    batch.set(doc(db, 'teams', capture.teamId, 'captures', capture.id), capturePayload);

    const ledgerPayload: Record<string, unknown> = {
      photoCode: capture.photoCode,
      authorId: capture.authorId,
      sha256: capture.sha256.slice(0, 64),
      source: capture.source,
      mediaType: capture.mediaType,
      networkTimeIso: (capture.networkTimeIso || capture.capturedAtIso).slice(0, 40),
      clockDriftSec: typeof capture.clockDriftSec === 'number' ? capture.clockDriftSec : 0,
      address: (capture.address || '').slice(0, 300),
      projectName: capture.projectName.slice(0, 120),
      createdAt: serverTimestamp(),
    };
    if (typeof capture.lat === 'number' && Number.isFinite(capture.lat)) ledgerPayload.lat = capture.lat;
    if (typeof capture.lng === 'number' && Number.isFinite(capture.lng)) ledgerPayload.lng = capture.lng;

    batch.set(doc(db, 'verificationLedger', capture.photoCode), ledgerPayload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCaptureDoc(
  teamId: string,
  captureId: string,
  updates: Partial<Pick<FieldCapture, 'notes' | 'tags' | 'driveFileUrl' | 'aiVerdict' | 'aiSummary' | 'thumbnailDataUrl'>>,
): Promise<void> {
  const path = `teams/${teamId}/captures/${captureId}`;
  try {
    const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
    if (updates.notes !== undefined) payload.notes = updates.notes.slice(0, 1000);
    if (updates.tags !== undefined) payload.tags = updates.tags.slice(0, 12).map((t) => t.slice(0, 48));
    if (updates.driveFileUrl !== undefined) payload.driveFileUrl = updates.driveFileUrl.slice(0, 500);
    if (updates.aiVerdict !== undefined) payload.aiVerdict = updates.aiVerdict.slice(0, 40);
    if (updates.aiSummary !== undefined) payload.aiSummary = updates.aiSummary.slice(0, 600);
    if (updates.thumbnailDataUrl !== undefined)
      payload.thumbnailDataUrl = updates.thumbnailDataUrl.slice(0, 239000);
    await updateDoc(doc(db, 'teams', teamId, 'captures', captureId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCaptureDoc(teamId: string, captureId: string): Promise<void> {
  const path = `teams/${teamId}/captures/${captureId}`;
  try {
    await deleteDoc(doc(db, 'teams', teamId, 'captures', captureId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAttendanceLogDoc(log: AttendanceLog): Promise<void> {
  const path = `teams/${log.teamId}/attendance/${log.id}`;
  try {
    const payload: Record<string, unknown> = {
      id: log.id,
      teamId: log.teamId,
      userId: log.userId,
      userName: log.userName.slice(0, 120),
      dateKey: log.dateKey,
      eventType: log.eventType,
      photoCode: log.photoCode,
      captureId: (log.captureId || '').slice(0, 128),
      address: (log.address || '').slice(0, 300),
      timestampIso: log.timestampIso.slice(0, 40),
      thumbnailDataUrl: (log.thumbnailDataUrl || '').slice(0, 179000),
      createdAt: serverTimestamp(),
    };
    if (typeof log.lat === 'number' && Number.isFinite(log.lat)) payload.lat = log.lat;
    if (typeof log.lng === 'number' && Number.isFinite(log.lng)) payload.lng = log.lng;
    await setDoc(doc(db, 'teams', log.teamId, 'attendance', log.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveChecklistRunDoc(
  run: ChecklistRun,
  isNew: boolean,
  updateAssignmentMeta = false,
): Promise<void> {
  const path = `teams/${run.teamId}/checklists/${run.id}`;
  const buildPayload = (steps: ChecklistRun['steps']) => ({
    steps,
    meta: {
      gpsAddress: run.gpsAddress || '',
      postalCode: run.postalCode || '',
      plusCode: run.plusCode || '',
      ...(typeof run.lat === 'number' ? {lat: run.lat} : {}),
      ...(typeof run.lng === 'number' ? {lng: run.lng} : {}),
      ...(run.submittedAtIso ? {submittedAtIso: run.submittedAtIso} : {}),
      ...(run.submittedByName ? {submittedByName: run.submittedByName} : {}),
      ...(run.reviewNote ? {reviewNote: run.reviewNote} : {}),
    },
  });

  // Never slice mid-JSON: gracefully shrink embedded thumbnails if a huge checklist approaches 470 KB
  let serializedSteps = run.steps;
  let stepsJson = JSON.stringify(buildPayload(serializedSteps));
  if (stepsJson.length > 470000) {
    serializedSteps = serializedSteps.map((s) => ({...s, photoThumbnails: []}));
    stepsJson = JSON.stringify(buildPayload(serializedSteps));
  }
  if (stepsJson.length > 470000) {
    // Keep IDs (so full-res captures still resolve) while shedding excess embedded data URLs only if extreme
    serializedSteps = serializedSteps.map((s) => ({
      ...s,
      beforeThumbnail: s.beforeThumbnail && s.beforeThumbnail.length <= 8000 ? s.beforeThumbnail : undefined,
      afterThumbnail: s.afterThumbnail && s.afterThumbnail.length <= 8000 ? s.afterThumbnail : undefined,
      photoThumbnails: [],
    }));
    stepsJson = JSON.stringify(buildPayload(serializedSteps));
  }
  try {
    if (isNew) {
      await setDoc(doc(db, 'teams', run.teamId, 'checklists', run.id), {
        id: run.id,
        teamId: run.teamId,
        projectId: run.projectId,
        title: run.title.slice(0, 120),
        locationName: (run.locationName || '').slice(0, 160),
        description: (run.description || '').slice(0, 1000),
        authorId: run.authorId,
        authorName: run.authorName.slice(0, 120),
        assigneeId: (run.assigneeId || '').slice(0, 128),
        assigneeName: (run.assigneeName || '').slice(0, 120),
        status: run.status,
        completedSteps: run.completedSteps,
        totalSteps: run.totalSteps,
        stepsJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (updateAssignmentMeta) {
      await updateDoc(doc(db, 'teams', run.teamId, 'checklists', run.id), {
        title: run.title.slice(0, 120),
        locationName: (run.locationName || '').slice(0, 160),
        description: (run.description || '').slice(0, 1000),
        assigneeId: (run.assigneeId || '').slice(0, 128),
        assigneeName: (run.assigneeName || '').slice(0, 120),
        status: run.status,
        completedSteps: run.completedSteps,
        totalSteps: run.totalSteps,
        stepsJson,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'teams', run.teamId, 'checklists', run.id), {
        status: run.status,
        completedSteps: run.completedSteps,
        stepsJson,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function lookupVerificationCode(rawCode: string): Promise<VerificationLedgerEntry | null> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 14) return null;
  const path = `verificationLedger/${code}`;
  try {
    const snap = await getDoc(doc(db, 'verificationLedger', code));
    if (!snap.exists()) return null;
    return snap.data() as VerificationLedgerEntry;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

// =============================================================================
// Team Management: Direct Member Add/Remove, Store Tasks, and Real-Time Chat
// =============================================================================

export async function addTeamMemberManually(
  teamId: string,
  input: {displayName: string; email?: string; role: Exclude<TeamRole, 'owner'>},
): Promise<TeamMember> {
  const memberId = makeSafeId('mbr');
  const displayName = input.displayName.trim().slice(0, 120) || 'Integrante';
  const email = (input.email || '').trim().toLowerCase().slice(0, 200);
  const path = `teams/${teamId}/members/${memberId}`;
  try {
    const payload: Record<string, unknown> = {
      uid: memberId,
      teamId,
      displayName,
      role: input.role,
      joinedAt: serverTimestamp(),
    };
    if (email) payload.email = email;
    await setDoc(doc(db, 'teams', teamId, 'members', memberId), payload);
    return {
      uid: memberId,
      teamId,
      displayName,
      email: email || undefined,
      role: input.role,
      joinedAtIso: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeTeamMember(teamId: string, memberId: string): Promise<void> {
  const path = `teams/${teamId}/members/${memberId}`;
  try {
    await deleteDoc(doc(db, 'teams', teamId, 'members', memberId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeTeamMembers(
  teamId: string,
  onData: (members: TeamMember[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(collection(db, 'teams', teamId, 'members'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const list: TeamMember[] = snap.docs.map((d) => {
        const raw = d.data() as Record<string, any>;
        return {
          uid: raw.uid || d.id,
          teamId: raw.teamId || teamId,
          displayName: raw.displayName || 'Integrante',
          email: raw.email || undefined,
          role: (raw.role || 'field_tech') as TeamRole,
          joinedAtIso: raw.joinedAt?.toDate ? raw.joinedAt.toDate().toISOString() : undefined,
        };
      });
      onData(list);
    },
    (err) => {
      console.error('Team members live sync error:', err);
      onError?.(err);
    },
  );
}

function parseTeamTaskDoc(raw: Record<string, any>, fallbackId: string): import('../types/geocam').TeamTask {
  return {
    id: raw.id || fallbackId,
    teamId: raw.teamId || '',
    title: raw.title || '',
    description: raw.description || '',
    pdvId: raw.pdvId || '',
    pdvName: raw.pdvName || '',
    assigneeId: raw.assigneeId || '',
    assigneeName: raw.assigneeName || '',
    assigneeEmail: raw.assigneeEmail || '',
    priority: (raw.priority || 'normal') as import('../types/geocam').TeamTaskPriority,
    status: (raw.status || 'pending') as import('../types/geocam').TeamTaskStatus,
    dueDate: raw.dueDate || '',
    createdBy: raw.createdBy || '',
    createdByName: raw.createdByName || '',
    createdAtIso: raw.createdAt?.toDate ? raw.createdAt.toDate().toISOString() : new Date().toISOString(),
    updatedAtIso: raw.updatedAt?.toDate ? raw.updatedAt.toDate().toISOString() : new Date().toISOString(),
  };
}

export function subscribeTeamTasks(
  teamId: string,
  onData: (tasks: import('../types/geocam').TeamTask[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'teams', teamId, 'tasks'),
    orderBy('createdAt', 'desc'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => parseTeamTaskDoc(d.data(), d.id)));
    },
    (err) => {
      console.error('Team tasks real-time sync error:', err);
      onError?.(err);
    },
  );
}

export async function createTeamTask(
  teamId: string,
  input: {
    title: string;
    description?: string;
    pdvId?: string;
    pdvName?: string;
    assigneeId: string;
    assigneeName: string;
    assigneeEmail?: string;
    priority: import('../types/geocam').TeamTaskPriority;
    dueDate?: string;
    createdBy: string;
    createdByName: string;
  },
): Promise<import('../types/geocam').TeamTask> {
  const id = makeSafeId('tsk');
  const path = `teams/${teamId}/tasks/${id}`;
  const payload: Record<string, unknown> = {
    id,
    teamId,
    title: input.title.trim().slice(0, 140),
    description: (input.description || '').trim().slice(0, 800),
    pdvId: (input.pdvId || '').trim().slice(0, 128),
    pdvName: (input.pdvName || '').trim().slice(0, 140),
    assigneeId: input.assigneeId.trim().slice(0, 128),
    assigneeName: input.assigneeName.trim().slice(0, 120),
    assigneeEmail: (input.assigneeEmail || '').trim().toLowerCase().slice(0, 200),
    priority: input.priority,
    status: 'pending',
    dueDate: (input.dueDate || '').trim().slice(0, 24),
    createdBy: input.createdBy,
    createdByName: input.createdByName.trim().slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'teams', teamId, 'tasks', id), payload);
    const nowIso = new Date().toISOString();
    return {
      id,
      teamId,
      title: payload.title as string,
      description: payload.description as string,
      pdvId: payload.pdvId as string,
      pdvName: payload.pdvName as string,
      assigneeId: payload.assigneeId as string,
      assigneeName: payload.assigneeName as string,
      assigneeEmail: payload.assigneeEmail as string,
      priority: input.priority,
      status: 'pending',
      dueDate: payload.dueDate as string,
      createdBy: input.createdBy,
      createdByName: payload.createdByName as string,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTeamTaskStatus(
  teamId: string,
  taskId: string,
  status: import('../types/geocam').TeamTaskStatus,
): Promise<void> {
  const path = `teams/${teamId}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'teams', teamId, 'tasks', taskId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTeamTask(teamId: string, taskId: string): Promise<void> {
  const path = `teams/${teamId}/tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'teams', teamId, 'tasks', taskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function parseTeamMessageDoc(
  raw: Record<string, any>,
  fallbackId: string,
): import('../types/geocam').TeamMessage {
  return {
    id: raw.id || fallbackId,
    teamId: raw.teamId || '',
    senderId: raw.senderId || '',
    senderName: raw.senderName || 'Integrante',
    senderRole: (raw.senderRole || 'field_tech') as TeamRole,
    recipientId: raw.recipientId || 'ALL',
    recipientName: raw.recipientName || '',
    recipientEmail: raw.recipientEmail || '',
    text: raw.text || '',
    relatedPdvName: raw.relatedPdvName || '',
    createdAtIso: raw.createdAt?.toDate ? raw.createdAt.toDate().toISOString() : new Date().toISOString(),
  };
}

export function subscribeTeamMessages(
  teamId: string,
  onData: (messages: import('../types/geocam').TeamMessage[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const q = query(
    collection(db, 'teams', teamId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(120),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseTeamMessageDoc(d.data(), d.id))
        .reverse();
      onData(list);
    },
    (err) => {
      console.error('Team messages real-time sync error:', err);
      onError?.(err);
    },
  );
}

export async function sendTeamMessage(
  teamId: string,
  input: {
    senderId: string;
    senderName: string;
    senderRole: TeamRole;
    recipientId: string;
    recipientName?: string;
    recipientEmail?: string;
    text: string;
    relatedPdvName?: string;
  },
): Promise<import('../types/geocam').TeamMessage> {
  const id = makeSafeId('msg');
  const path = `teams/${teamId}/messages/${id}`;
  const cleanText = input.text.trim().slice(0, 1000);
  const payload: Record<string, unknown> = {
    id,
    teamId,
    senderId: input.senderId,
    senderName: input.senderName.trim().slice(0, 120) || 'Integrante',
    senderRole: input.senderRole,
    recipientId: (input.recipientId || 'ALL').trim().slice(0, 128),
    recipientName: (input.recipientName || '').trim().slice(0, 120),
    recipientEmail: (input.recipientEmail || '').trim().toLowerCase().slice(0, 200),
    text: cleanText,
    relatedPdvName: (input.relatedPdvName || '').trim().slice(0, 140),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'teams', teamId, 'messages', id), payload);
    return {
      id,
      teamId,
      senderId: input.senderId,
      senderName: payload.senderName as string,
      senderRole: input.senderRole,
      recipientId: payload.recipientId as string,
      recipientName: payload.recipientName as string,
      recipientEmail: payload.recipientEmail as string,
      text: cleanText,
      relatedPdvName: payload.relatedPdvName as string,
      createdAtIso: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTeamMessage(teamId: string, messageId: string): Promise<void> {
  const path = `teams/${teamId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'teams', teamId, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
