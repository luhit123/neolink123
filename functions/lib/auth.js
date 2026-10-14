"use strict";
/**
 * Server-side account administration and sanitized profile lookup.
 *
 * Firebase Authentication is the only password authority. Firestore stores
 * account metadata and authorization context, never passwords or password
 * hashes. The browser signs in with Firebase's email/password provider and
 * then calls getAuthenticatedProfile for a tenant-scoped application profile.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAuthAuditLogs = exports.deleteInstitutionStaffAccount = exports.updateInstitutionStaffAccount = exports.createInstitutionStaffAccount = exports.listInstitutionStaff = exports.createSecureUser = exports.getAuthenticatedProfile = void 0;
const functions = require("firebase-functions");
const crypto_1 = require("crypto");
const firebaseAdmin_1 = require("./firebaseAdmin");
const FUNCTION_REGION = 'asia-southeast1';
const STAFF_ROLES = new Set(['Doctor', 'Nurse', 'Data Operator']);
const ACTIVE_ROLES = new Set(['Admin', 'Official', 'SuperAdmin', ...STAFF_ROLES]);
const logAudit = async (event) => {
    try {
        await firebaseAdmin_1.db.collection('authAuditLogs').add(Object.assign(Object.assign({}, event), { timestamp: new Date().toISOString() }));
    }
    catch (error) {
        console.error('Auth audit logging failed');
    }
};
const hasSuperAdminAccess = async (context) => {
    var _a, _b;
    if (!context.auth)
        return false;
    if (context.auth.token.role === 'SuperAdmin')
        return true;
    const email = (_a = context.auth.token.email) === null || _a === void 0 ? void 0 : _a.toLowerCase();
    if (!email)
        return false;
    const snapshot = await firebaseAdmin_1.db.collection('superAdmins').doc(email).get();
    return snapshot.exists && ((_b = snapshot.data()) === null || _b === void 0 ? void 0 : _b.enabled) !== false;
};
const normalizeRole = (value) => {
    const role = String(value || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
    if (role === 'admin')
        return 'Admin';
    if (role === 'official')
        return 'Official';
    if (role === 'superadmin')
        return 'SuperAdmin';
    if (role === 'doctor')
        return 'Doctor';
    if (role === 'nurse')
        return 'Nurse';
    if (role === 'dataoperator' || role === 'data operator' || role === 'data entry operator')
        return 'Data Operator';
    return null;
};
const isStaffRole = (role) => Boolean(role && STAFF_ROLES.has(role));
// ============================================================================
// ADMIN-ISSUED PASSWORDS
// ============================================================================
// A password generated for someone by an admin (new account or reset) is tracked
// until they replace it, so the app can suggest changing it. Changing it is the
// user's choice ("Change now" / "Later"). State lives in the server-only
// passwordState/{uid} collection.
//
// "Has the user changed it?" is answered by Firebase Auth itself: every password
// change (in-app, or via the reset email) moves the user's tokensValidAfterTime
// forward. If that is later than the moment the temporary password was issued,
// the user has set their own.
const PASSWORD_STATE = 'passwordState';
const markPasswordTemporary = async (uid, setByEmail) => {
    await firebaseAdmin_1.db.collection(PASSWORD_STATE).doc(uid).set({
        mustChange: true,
        tempSetAt: Date.now(),
        setBy: setByEmail,
    });
};
/**
 * First passwords (new account or admin reset) are generated here, shown once to
 * the admin to hand over, and stored only by Firebase Auth. Format: three groups
 * of four easy-to-read characters, e.g. "Kp7m-Q2xr-9Hdw" (no 0/O, 1/l/I).
 * The person can replace it whenever they like: in the app, or via the
 * "Forgot password?" email.
 */
const READABLE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const generateInitialPassword = () => {
    for (;;) {
        const chars = Array.from({ length: 12 }, () => READABLE_ALPHABET[(0, crypto_1.randomInt)(READABLE_ALPHABET.length)]).join('');
        if (/[A-Z]/.test(chars) && /[a-z]/.test(chars) && /\d/.test(chars)) {
            return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
        }
    }
};
/** Session revocation (e.g. disabling an account) also moves tokensValidAfterTime;
 *  re-stamp a pending temporary password so that is not mistaken for a change. */
const restampPendingTemporaryPassword = async (uid) => {
    var _a;
    const ref = firebaseAdmin_1.db.collection(PASSWORD_STATE).doc(uid);
    const snapshot = await ref.get();
    if (snapshot.exists && ((_a = snapshot.data()) === null || _a === void 0 ? void 0 : _a.mustChange) === true) {
        await ref.update({ tempSetAt: Date.now() });
    }
};
/** True while the user is still on an admin-issued password. Clears the flag once
 *  Firebase Auth shows the password was changed after it was issued. */
const resolveTemporaryPassword = async (uid) => {
    const ref = firebaseAdmin_1.db.collection(PASSWORD_STATE).doc(uid);
    const snapshot = await ref.get();
    const state = snapshot.data();
    if (!snapshot.exists || (state === null || state === void 0 ? void 0 : state.mustChange) !== true)
        return false;
    const user = await firebaseAdmin_1.auth.getUser(uid);
    const validAfter = user.tokensValidAfterTime ? Date.parse(user.tokensValidAfterTime) : 0;
    if (validAfter > Number(state.tempSetAt || 0)) {
        await ref.update({ mustChange: false, changedAt: new Date().toISOString() });
        await logAudit({
            action: 'TEMP_PASSWORD_REPLACED',
            email: user.email,
            status: 'success',
            details: 'User replaced the admin-issued temporary password',
        });
        return false;
    }
    return true;
};
const getInstitutionAdminAccess = async (context, institutionId) => {
    var _a, _b;
    if (!((_a = context.auth) === null || _a === void 0 ? void 0 : _a.uid) || !institutionId)
        return false;
    if (await hasSuperAdminAccess(context))
        return true;
    const tokenRole = normalizeRole(context.auth.token.role);
    const tokenInstitutionId = typeof context.auth.token.institutionId === 'string'
        ? context.auth.token.institutionId
        : '';
    if (tokenRole === 'Admin' && tokenInstitutionId === institutionId)
        return true;
    const institutionSnapshot = await firebaseAdmin_1.db.collection('institutions').doc(institutionId).get();
    const institution = institutionSnapshot.data();
    return institutionSnapshot.exists &&
        (institution === null || institution === void 0 ? void 0 : institution.isActive) !== false &&
        typeof (institution === null || institution === void 0 ? void 0 : institution.adminEmail) === 'string' &&
        institution.adminEmail.toLowerCase() === ((_b = context.auth.token.email) === null || _b === void 0 ? void 0 : _b.toLowerCase());
};
const assertStaffTarget = async (context, docId) => {
    var _a;
    if (!((_a = context.auth) === null || _a === void 0 ? void 0 : _a.uid) || !docId) {
        throw new functions.https.HttpsError('invalid-argument', 'Staff account is required');
    }
    const staffRef = firebaseAdmin_1.db.collection('approved_users').doc(docId);
    const staffSnapshot = await staffRef.get();
    if (!staffSnapshot.exists) {
        throw new functions.https.HttpsError('not-found', 'Staff account not found');
    }
    const staff = staffSnapshot.data() || {};
    const role = normalizeRole(staff.role);
    if (!isStaffRole(role) || typeof staff.institutionId !== 'string') {
        throw new functions.https.HttpsError('permission-denied', 'Only institution staff accounts can be managed here');
    }
    if (!(await getInstitutionAdminAccess(context, staff.institutionId))) {
        throw new functions.https.HttpsError('permission-denied', 'You cannot manage staff for this institution');
    }
    return {
        staffRef,
        staffSnapshot,
        staff: Object.assign(Object.assign({}, staff), { role }),
        institutionId: staff.institutionId,
    };
};
// ============================================================================
// AUTHENTICATED PROFILE LOOKUP
// ============================================================================
// The browser must not read account collections directly: historical records
// may contain credential fields. Return only the fields required by the UI.
exports.getAuthenticatedProfile = functions.region(FUNCTION_REGION).https.onCall(async (_data, context) => {
    var _a, _b;
    if (!((_a = context.auth) === null || _a === void 0 ? void 0 : _a.uid) || !context.auth.token.email) {
        throw new functions.https.HttpsError('unauthenticated', 'Authentication required');
    }
    const signInProvider = (_b = context.auth.token.firebase) === null || _b === void 0 ? void 0 : _b.sign_in_provider;
    if (signInProvider && signInProvider !== 'password') {
        throw new functions.https.HttpsError('permission-denied', 'Email and password login is required');
    }
    const email = context.auth.token.email.toLowerCase();
    const safeAccount = (accountCollection, id, data, roleOverride) => {
        var _a, _b, _c;
        const role = normalizeRole(roleOverride || data.role || (accountCollection === 'institutions' ? 'Admin' : ''));
        if (!role)
            return null;
        return {
            id,
            collection: accountCollection,
            uid: String(data.firebaseUid || data.uid || ''),
            email: String(data.email || data.adminEmail || email).toLowerCase(),
            displayName: String(data.displayName || data.adminName || data.name || email),
            role,
            // Global accounts (SuperAdmin) do not belong to an institution. Use
            // explicit nulls so the sanitized profile can always be persisted by
            // Firestore, which rejects undefined document values.
            institutionId: accountCollection === 'institutions' ? id : ((_a = data.institutionId) !== null && _a !== void 0 ? _a : null),
            institutionName: accountCollection === 'institutions' ? ((_b = data.name) !== null && _b !== void 0 ? _b : null) : ((_c = data.institutionName) !== null && _c !== void 0 ? _c : null),
            addedBy: String(data.addedBy || data.createdBy || ''),
            addedAt: String(data.addedAt || data.approvedAt || data.createdAt || new Date().toISOString()),
            enabled: accountCollection === 'institutions' ? data.isActive !== false : data.enabled !== false,
            assignedDistrict: data.assignedDistrict,
            allowedDashboards: Array.isArray(data.allowedDashboards) ? data.allowedDashboards : undefined,
            canViewAllInstitutions: data.canViewAllInstitutions === true,
            assignedInstitutionIds: Array.isArray(data.assignedInstitutionIds) ? data.assignedInstitutionIds : undefined,
            designation: data.designation,
            department: data.department,
        };
    };
    const [userSnapshot, superAdminSnapshot, institutionSnapshot, officialSnapshot, approvedSnapshot] = await Promise.all([
        firebaseAdmin_1.db.collection('users').doc(context.auth.uid).get(),
        firebaseAdmin_1.db.collection('superAdmins').doc(email).get(),
        firebaseAdmin_1.db.collection('institutions').where('adminEmail', '==', email).limit(5).get(),
        firebaseAdmin_1.db.collection('officials').where('email', '==', email).limit(5).get(),
        firebaseAdmin_1.db.collection('approved_users').where('email', '==', email).limit(20).get(),
    ]);
    // Prefer server-managed account metadata over the cached users profile. This
    // ensures a staff role/status change takes effect on the next sign-in even
    // when the previous users/{uid} profile still contains an older role.
    const allAccountRecords = [
        ...institutionSnapshot.docs.map((snapshot) => safeAccount('institutions', snapshot.id, snapshot.data(), 'Admin')),
        ...officialSnapshot.docs.map((snapshot) => safeAccount('officials', snapshot.id, snapshot.data(), 'Official')),
        ...approvedSnapshot.docs.map((snapshot) => safeAccount('approved_users', snapshot.id, snapshot.data())),
        ...(userSnapshot.exists ? [safeAccount('users', userSnapshot.id, userSnapshot.data() || {})] : []),
    ].filter((account) => Boolean(account));
    if (superAdminSnapshot.exists) {
        const account = safeAccount('superAdmins', superAdminSnapshot.id, superAdminSnapshot.data() || {}, 'SuperAdmin');
        if (account)
            allAccountRecords.unshift(account);
    }
    const disabledAccount = allAccountRecords.find((account) => !account.enabled);
    if (disabledAccount) {
        throw new functions.https.HttpsError('permission-denied', 'Your account is disabled');
    }
    const accounts = allAccountRecords.filter((account) => account.enabled);
    const selected = accounts.find((account) => account.email === email) ||
        accounts.find((account) => account.role === 'SuperAdmin') ||
        accounts.find((account) => account.role === 'Official') ||
        accounts
            .filter((account) => account.role === 'Admin')
            .sort((a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime())[0];
    if (!selected || !ACTIVE_ROLES.has(selected.role)) {
        throw new functions.https.HttpsError('permission-denied', 'Your account is not authorized');
    }
    const allRoles = Array.from(new Set(accounts.map((account) => account.role)))
        .filter((role) => ACTIVE_ROLES.has(role));
    const profile = {
        uid: context.auth.uid,
        email,
        displayName: selected.displayName,
        role: selected.role,
        institutionId: selected.institutionId,
        institutionName: selected.institutionName,
        createdAt: selected.addedAt,
        lastLoginAt: new Date().toISOString(),
        allRoles,
    };
    await firebaseAdmin_1.db.collection('users').doc(context.auth.uid).set(profile, { merge: true });
    const institutionAccount = selected.institutionId ? selected : accounts.find((account) => account.role === 'Admin');
    const institutionUserData = institutionAccount ? {
        id: institutionAccount.id,
        uid: institutionAccount.uid || context.auth.uid,
        email: institutionAccount.email,
        displayName: institutionAccount.displayName,
        role: institutionAccount.role,
        institutionId: institutionAccount.institutionId,
        institutionName: institutionAccount.institutionName,
        addedBy: institutionAccount.addedBy,
        addedAt: institutionAccount.addedAt,
        enabled: institutionAccount.enabled,
        assignedDistrict: institutionAccount.assignedDistrict,
        allowedDashboards: institutionAccount.allowedDashboards,
    } : null;
    const official = accounts.find((account) => account.role === 'Official');
    const officialData = official ? {
        id: official.id,
        email: official.email,
        displayName: official.displayName,
        designation: official.designation || '',
        department: official.department,
        enabled: official.enabled,
        canViewAllInstitutions: official.canViewAllInstitutions,
        assignedInstitutionIds: official.assignedInstitutionIds,
        addedBy: official.addedBy,
        addedAt: official.addedAt,
    } : null;
    // Still on the password an admin gave them: the app suggests changing it.
    const temporaryPassword = await resolveTemporaryPassword(context.auth.uid);
    return { profile, institutionUserData, officialData, temporaryPassword };
});
// ============================================================================
// CREATE ACCOUNT (SuperAdmin only)
// ============================================================================
exports.createSecureUser = functions.region(FUNCTION_REGION).https.onCall(async (data, context) => {
    var _a, _b;
    if (!(await hasSuperAdminAccess(context))) {
        throw new functions.https.HttpsError('permission-denied', 'SuperAdmin only');
    }
    const email = typeof (data === null || data === void 0 ? void 0 : data.email) === 'string' ? data.email.trim().toLowerCase() : '';
    // Older admin screens send their own password; otherwise generate one here.
    const password = typeof (data === null || data === void 0 ? void 0 : data.password) === 'string' && data.password ? data.password : generateInitialPassword();
    const displayName = typeof (data === null || data === void 0 ? void 0 : data.displayName) === 'string' ? data.displayName.trim().slice(0, 200) : '';
    const role = normalizeRole(data === null || data === void 0 ? void 0 : data.role);
    const accountCollection = typeof (data === null || data === void 0 ? void 0 : data.collection) === 'string' ? data.collection : '';
    const institutionId = typeof (data === null || data === void 0 ? void 0 : data.institutionId) === 'string' ? data.institutionId.trim() : '';
    const institutionName = typeof (data === null || data === void 0 ? void 0 : data.institutionName) === 'string' ? data.institutionName.trim().slice(0, 200) : '';
    if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 8 || password.length > 128 || !role) {
        throw new functions.https.HttpsError('invalid-argument', 'Invalid account details');
    }
    const validCollection = (role === 'Official' && accountCollection === 'officials') ||
        (role === 'Admin' && accountCollection === 'approved_users') ||
        (role === 'SuperAdmin' && accountCollection === 'superAdmins');
    if (!validCollection || (role === 'Admin' && !institutionId)) {
        throw new functions.https.HttpsError('invalid-argument', 'Invalid account role');
    }
    const metadata = role === 'Official' && (data === null || data === void 0 ? void 0 : data.metadata) && typeof data.metadata === 'object' ? {
        designation: typeof data.metadata.designation === 'string' ? data.metadata.designation.slice(0, 200) : '',
        department: typeof data.metadata.department === 'string' ? data.metadata.department.slice(0, 200) : undefined,
        district: typeof data.metadata.district === 'string' ? data.metadata.district.slice(0, 100) : undefined,
        state: typeof data.metadata.state === 'string' ? data.metadata.state.slice(0, 100) : undefined,
        phoneNumber: typeof data.metadata.phoneNumber === 'string' ? data.metadata.phoneNumber.slice(0, 40) : undefined,
        canViewAllInstitutions: data.metadata.canViewAllInstitutions === true,
        assignedInstitutionIds: Array.isArray(data.metadata.assignedInstitutionIds)
            ? data.metadata.assignedInstitutionIds.filter((id) => typeof id === 'string').slice(0, 100)
            : undefined,
    } : {};
    let firebaseUid = null;
    let accountDoc = null;
    try {
        const firebaseUser = await firebaseAdmin_1.auth.createUser({
            email,
            password,
            displayName: displayName || email,
            emailVerified: true,
        });
        firebaseUid = firebaseUser.uid;
        await firebaseAdmin_1.auth.setCustomUserClaims(firebaseUid, {
            role,
            institutionId: institutionId || null,
            institutionName: institutionName || null,
        });
        const accountRef = role === 'SuperAdmin'
            ? firebaseAdmin_1.db.collection(accountCollection).doc(email)
            : firebaseAdmin_1.db.collection(accountCollection).doc();
        await accountRef.set(Object.assign({ email, displayName: displayName || email, role, institutionId: institutionId || null, institutionName: institutionName || null, enabled: true, firebaseUid, createdAt: new Date().toISOString(), createdBy: ((_a = context.auth) === null || _a === void 0 ? void 0 : _a.uid) || 'superadmin' }, metadata));
        accountDoc = accountRef;
        await markPasswordTemporary(firebaseUid, ((_b = context.auth) === null || _b === void 0 ? void 0 : _b.token.email) || 'superadmin');
        await logAudit({
            action: 'ACCOUNT_CREATED',
            email,
            status: 'success',
            details: `Created ${role}`,
        });
        // initialPassword is returned once so the SuperAdmin can hand it over.
        return { success: true, uid: firebaseUid, docId: accountDoc.id, initialPassword: password };
    }
    catch (error) {
        if (accountDoc)
            await accountDoc.delete().catch(() => undefined);
        if (firebaseUid)
            await firebaseAdmin_1.auth.deleteUser(firebaseUid).catch(() => undefined);
        await logAudit({
            action: 'ACCOUNT_CREATE_FAILED',
            email,
            status: 'failure',
            details: 'Account creation failed',
        });
        if ((error === null || error === void 0 ? void 0 : error.code) === 'auth/email-already-exists') {
            throw new functions.https.HttpsError('already-exists', 'An account with that email already exists');
        }
        throw new functions.https.HttpsError('internal', 'Unable to create account');
    }
});
// ============================================================================
// INSTITUTION STAFF ACCOUNT LIFECYCLE
// ============================================================================
// Staff credentials are created and changed only through Admin SDK callables.
// Firestore stores role metadata, never passwords or password hashes.
exports.listInstitutionStaff = functions.region(FUNCTION_REGION).https.onCall(async (data, context) => {
    const institutionId = typeof (data === null || data === void 0 ? void 0 : data.institutionId) === 'string' ? data.institutionId.trim() : '';
    if (!institutionId || !(await getInstitutionAdminAccess(context, institutionId))) {
        throw new functions.https.HttpsError('permission-denied', 'Institution admin access required');
    }
    const snapshot = await firebaseAdmin_1.db.collection('approved_users')
        .where('institutionId', '==', institutionId)
        .limit(200)
        .get();
    const staff = snapshot.docs
        .map((staffDoc) => {
        const record = staffDoc.data();
        const role = normalizeRole(record.role);
        if (!isStaffRole(role))
            return null;
        return {
            id: staffDoc.id,
            uid: String(record.firebaseUid || staffDoc.id),
            email: String(record.email || '').toLowerCase(),
            displayName: String(record.displayName || record.email || 'Staff member'),
            role,
            institutionId,
            institutionName: String(record.institutionName || ''),
            enabled: record.enabled !== false,
            createdAt: String(record.createdAt || ''),
            createdBy: String(record.createdByEmail || record.createdBy || ''),
            updatedAt: record.updatedAt ? String(record.updatedAt) : undefined,
        };
    })
        .filter((record) => Boolean(record))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    return { staff };
});
exports.createInstitutionStaffAccount = functions.region(FUNCTION_REGION).https.onCall(async (data, context) => {
    var _a, _b, _c;
    const institutionId = typeof (data === null || data === void 0 ? void 0 : data.institutionId) === 'string' ? data.institutionId.trim() : '';
    if (!institutionId || !(await getInstitutionAdminAccess(context, institutionId))) {
        throw new functions.https.HttpsError('permission-denied', 'Institution admin access required');
    }
    const institutionSnapshot = await firebaseAdmin_1.db.collection('institutions').doc(institutionId).get();
    const institution = institutionSnapshot.data() || {};
    if (!institutionSnapshot.exists || institution.isActive === false) {
        throw new functions.https.HttpsError('failed-precondition', 'This institution is not active');
    }
    const email = typeof (data === null || data === void 0 ? void 0 : data.email) === 'string' ? data.email.trim().toLowerCase() : '';
    // Older admin screens send their own password; otherwise generate one here.
    const adminChosenPassword = typeof (data === null || data === void 0 ? void 0 : data.password) === 'string' ? data.password : '';
    const password = adminChosenPassword || generateInitialPassword();
    const displayName = typeof (data === null || data === void 0 ? void 0 : data.displayName) === 'string' ? data.displayName.trim().slice(0, 200) : '';
    const role = normalizeRole(data === null || data === void 0 ? void 0 : data.role);
    if (!/^\S+@\S+\.\S+$/.test(email) || (adminChosenPassword && (adminChosenPassword.length < 12 || adminChosenPassword.length > 128)) || !displayName || !isStaffRole(role)) {
        throw new functions.https.HttpsError('invalid-argument', 'Enter a name, a valid email and a staff role');
    }
    let firebaseUid = null;
    let staffRef = null;
    try {
        const firebaseUser = await firebaseAdmin_1.auth.createUser({
            email,
            password,
            displayName,
            emailVerified: false,
            disabled: false,
        });
        firebaseUid = firebaseUser.uid;
        await firebaseAdmin_1.auth.setCustomUserClaims(firebaseUid, {
            role,
            institutionId,
            institutionName: String(institution.name || ''),
        });
        staffRef = firebaseAdmin_1.db.collection('approved_users').doc(firebaseUid);
        await staffRef.set({
            firebaseUid,
            email,
            displayName,
            role,
            institutionId,
            institutionName: String(institution.name || ''),
            enabled: true,
            createdAt: new Date().toISOString(),
            createdBy: ((_a = context.auth) === null || _a === void 0 ? void 0 : _a.uid) || 'institution-admin',
            createdByEmail: ((_b = context.auth) === null || _b === void 0 ? void 0 : _b.token.email) || '',
        });
        await markPasswordTemporary(firebaseUid, ((_c = context.auth) === null || _c === void 0 ? void 0 : _c.token.email) || 'institution-admin');
        await logAudit({
            action: 'INSTITUTION_STAFF_CREATED',
            email,
            status: 'success',
            details: `Created ${role} account for institution ${institutionId}`,
        });
        // initialPassword is returned once so the admin can hand it over.
        return { success: true, id: staffRef.id, uid: firebaseUid, initialPassword: password };
    }
    catch (error) {
        if (staffRef)
            await staffRef.delete().catch(() => undefined);
        if (firebaseUid)
            await firebaseAdmin_1.auth.deleteUser(firebaseUid).catch(() => undefined);
        await logAudit({
            action: 'INSTITUTION_STAFF_CREATE_FAILED',
            email,
            status: 'failure',
            details: 'Institution staff account creation failed',
        });
        if ((error === null || error === void 0 ? void 0 : error.code) === 'auth/email-already-exists') {
            throw new functions.https.HttpsError('already-exists', 'An account with that email already exists');
        }
        throw new functions.https.HttpsError('internal', 'Unable to create staff account');
    }
});
exports.updateInstitutionStaffAccount = functions.region(FUNCTION_REGION).https.onCall(async (data, context) => {
    var _a, _b, _c;
    const docId = typeof (data === null || data === void 0 ? void 0 : data.id) === 'string' ? data.id.trim() : '';
    const target = await assertStaffTarget(context, docId);
    const currentRole = target.staff.role;
    const nextRole = (data === null || data === void 0 ? void 0 : data.role) === undefined ? currentRole : normalizeRole(data.role);
    const displayName = (data === null || data === void 0 ? void 0 : data.displayName) === undefined
        ? String(target.staff.displayName || '')
        : typeof data.displayName === 'string' ? data.displayName.trim().slice(0, 200) : '';
    // Reset: `generatePassword: true` makes the server create the new password and
    // return it once. (`newPassword` from older admin screens is still accepted.)
    const newPassword = (data === null || data === void 0 ? void 0 : data.generatePassword) === true
        ? generateInitialPassword()
        : (data === null || data === void 0 ? void 0 : data.newPassword) === undefined ? '' : String(data.newPassword);
    const enabled = (data === null || data === void 0 ? void 0 : data.enabled) === undefined ? target.staff.enabled !== false : data.enabled === true;
    if (!isStaffRole(nextRole) || !displayName || (newPassword && (newPassword.length < 12 || newPassword.length > 128))) {
        throw new functions.https.HttpsError('invalid-argument', 'Invalid staff account update');
    }
    const firebaseUid = String(target.staff.firebaseUid || target.staffRef.id);
    try {
        await firebaseAdmin_1.auth.updateUser(firebaseUid, Object.assign({ displayName, disabled: !enabled }, (newPassword ? { password: newPassword } : {})));
        await firebaseAdmin_1.auth.setCustomUserClaims(firebaseUid, {
            role: nextRole,
            institutionId: target.institutionId,
            institutionName: String(target.staff.institutionName || ''),
        });
        const now = new Date().toISOString();
        await target.staffRef.update({
            displayName,
            role: nextRole,
            enabled,
            updatedAt: now,
            updatedBy: ((_a = context.auth) === null || _a === void 0 ? void 0 : _a.uid) || 'institution-admin',
            updatedByEmail: ((_b = context.auth) === null || _b === void 0 ? void 0 : _b.token.email) || '',
        });
        await firebaseAdmin_1.db.collection('users').doc(firebaseUid).set({
            displayName,
            role: nextRole,
            institutionId: target.institutionId,
            institutionName: String(target.staff.institutionName || ''),
            enabled,
            updatedAt: now,
        }, { merge: true });
        if (!enabled)
            await firebaseAdmin_1.auth.revokeRefreshTokens(firebaseUid);
        if (newPassword) {
            // Admin reset: sign the user out everywhere and make the new password temporary.
            await firebaseAdmin_1.auth.revokeRefreshTokens(firebaseUid);
            await markPasswordTemporary(firebaseUid, ((_c = context.auth) === null || _c === void 0 ? void 0 : _c.token.email) || 'institution-admin');
        }
        else if (!enabled) {
            await restampPendingTemporaryPassword(firebaseUid);
        }
        await logAudit({
            action: 'INSTITUTION_STAFF_UPDATED',
            email: String(target.staff.email || ''),
            status: 'success',
            details: `Updated ${nextRole} account for institution ${target.institutionId}${newPassword ? ' (password reset by admin)' : ''}`,
        });
        return Object.assign({ success: true }, ((data === null || data === void 0 ? void 0 : data.generatePassword) === true ? { initialPassword: newPassword } : {}));
    }
    catch (error) {
        if ((error === null || error === void 0 ? void 0 : error.code) === 'auth/user-not-found') {
            throw new functions.https.HttpsError('not-found', 'Staff authentication account not found');
        }
        throw new functions.https.HttpsError('internal', 'Unable to update staff account');
    }
});
exports.deleteInstitutionStaffAccount = functions.region(FUNCTION_REGION).https.onCall(async (data, context) => {
    const docId = typeof (data === null || data === void 0 ? void 0 : data.id) === 'string' ? data.id.trim() : '';
    const target = await assertStaffTarget(context, docId);
    const firebaseUid = String(target.staff.firebaseUid || target.staffRef.id);
    const email = String(target.staff.email || '').toLowerCase();
    try {
        await firebaseAdmin_1.auth.revokeRefreshTokens(firebaseUid).catch(() => undefined);
        await firebaseAdmin_1.auth.deleteUser(firebaseUid);
        await target.staffRef.delete();
        await firebaseAdmin_1.db.collection('users').doc(firebaseUid).delete().catch(() => undefined);
        await firebaseAdmin_1.db.collection(PASSWORD_STATE).doc(firebaseUid).delete().catch(() => undefined);
        await logAudit({
            action: 'INSTITUTION_STAFF_REMOVED',
            email,
            status: 'success',
            details: `Removed staff account from institution ${target.institutionId}`,
        });
        return { success: true };
    }
    catch (error) {
        await logAudit({
            action: 'INSTITUTION_STAFF_REMOVE_FAILED',
            email,
            status: 'failure',
            details: 'Institution staff account removal failed',
        });
        if ((error === null || error === void 0 ? void 0 : error.code) === 'auth/user-not-found') {
            await target.staffRef.delete().catch(() => undefined);
            throw new functions.https.HttpsError('not-found', 'Staff authentication account not found');
        }
        throw new functions.https.HttpsError('internal', 'Unable to remove staff account');
    }
});
// ============================================================================
// AUTH AUDIT LOGS (SuperAdmin only)
// ============================================================================
exports.getAuthAuditLogs = functions.region(FUNCTION_REGION).https.onCall(async (data, context) => {
    if (!(await hasSuperAdminAccess(context))) {
        throw new functions.https.HttpsError('permission-denied', 'SuperAdmin only');
    }
    const requestedLimit = Number(data === null || data === void 0 ? void 0 : data.limit);
    const resultLimit = Number.isFinite(requestedLimit) ? Math.min(Math.max(1, requestedLimit), 500) : 100;
    const snapshot = await firebaseAdmin_1.db.collection('authAuditLogs')
        .orderBy('timestamp', 'desc')
        .limit(resultLimit)
        .get();
    return { logs: snapshot.docs.map((doc) => (Object.assign({ id: doc.id }, doc.data()))) };
});
//# sourceMappingURL=auth.js.map