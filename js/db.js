import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  getDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  orderBy,
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const dbase = getFirestore(app);

// ---------- Auth ----------
let currentUid = null;

export function watchAuth(cb) {
  onAuthStateChanged(auth, (user) => {
    currentUid = user ? user.uid : null;
    cb(user);
  });
}
export function signInWithGoogle() {
  return signInWithPopup(auth, new GoogleAuthProvider());
}
export function registerWithEmail(email, password) {
  return createUserWithEmailAndPassword(auth, email, password);
}
export function signInWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}
export function resetPassword(email) {
  return sendPasswordResetEmail(auth, email);
}
export function signOutUser() {
  return signOut(auth);
}

// ---------- Per-user data paths ----------
// Every account's data lives under users/{uid}/..., so each person only ever
// sees their own ledger.
function col(name) {
  if (!currentUid) throw new Error("Not signed in");
  return collection(dbase, "users", currentUid, name);
}
function ref(name, id) {
  if (!currentUid) throw new Error("Not signed in");
  return doc(dbase, "users", currentUid, name, id);
}

async function getAll(colName, ...constraints) {
  const q = constraints.length ? query(col(colName), ...constraints) : col(colName);
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ---------- Units ----------
export const Units = {
  list: () => getAll("units", orderBy("order", "asc")),
  add: (data) => addDoc(col("units"), data),
  update: (id, data) => updateDoc(ref("units", id), data),
  remove: (id) => deleteDoc(ref("units", id)),
};

// ---------- Tenancies ----------
export const Tenancies = {
  list: () => getAll("tenancies", orderBy("startDate", "desc")),
  listByUnit: (unitId) => getAll("tenancies", where("unitId", "==", unitId)),
  add: (data) => addDoc(col("tenancies"), data),
  update: (id, data) => updateDoc(ref("tenancies", id), data),
  remove: (id) => deleteDoc(ref("tenancies", id)),
};

// ---------- Payments ----------
export const Payments = {
  listByYear: (year) =>
    getAll(
      "payments",
      where("month", ">=", `${year}-01`),
      where("month", "<=", `${year}-12`)
    ),
  listByTenancy: (tenancyId) => getAll("payments", where("tenancyId", "==", tenancyId)),
  get: async (id) => {
    const s = await getDoc(ref("payments", id));
    return s.exists() ? { id: s.id, ...s.data() } : null;
  },
  add: (data) => addDoc(col("payments"), data),
  update: (id, data) => updateDoc(ref("payments", id), data),
  remove: (id) => deleteDoc(ref("payments", id)),
};

// ---------- Expenses ----------
export const Expenses = {
  listByYear: (year) => getAll("expenses", where("year", "==", Number(year))),
  add: (data) => addDoc(col("expenses"), data),
  update: (id, data) => updateDoc(ref("expenses", id), data),
  remove: (id) => deleteDoc(ref("expenses", id)),
};

// ---------- One-time import of data saved before accounts existed ----------
// Old data lives in top-level collections. Only the owner UID named in
// firestore.rules can read them; for everyone else these reads are simply denied.
// Units are copied last so a half-finished import never looks "complete".
const LEGACY_COLLECTIONS = ["payments", "expenses", "tenancies", "units"];

export const Legacy = {
  async countUnits() {
    try {
      const snap = await getDocs(collection(dbase, "units"));
      return snap.size;
    } catch {
      return 0;
    }
  },
  async importAll() {
    let total = 0;
    for (const name of LEGACY_COLLECTIONS) {
      const snap = await getDocs(collection(dbase, name));
      let batch = writeBatch(dbase);
      let inBatch = 0;
      for (const d of snap.docs) {
        batch.set(ref(name, d.id), d.data()); // same ids, so links between records survive
        inBatch++;
        total++;
        if (inBatch === 400) {
          await batch.commit();
          batch = writeBatch(dbase);
          inBatch = 0;
        }
      }
      if (inBatch) await batch.commit();
    }
    return total;
  },
};
