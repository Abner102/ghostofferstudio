# ADMIN_AND_PERMISSIONS.md - Complete Roles and Permissions Documentation

## OVERVIEW

Ghost Offers Studio implements a three-tier role system with granular permissions for Main Admins:

1. **Member** - Regular customer
2. **Main Admin** - Administrative staff with granular permissions
3. **Super Admin** - Full system access

## USER ROLES

### Member

**Description:** Regular customer of the platform

**Access:**
- Personal dashboard
- Business Brain management
- Agent marketplace
- Agent subscriptions
- Plugin connections
- Training content (based on membership tier)
- Video lessons (based on membership tier)
- Live sessions (based on membership tier)
- Notifications
- Profile settings

**Restrictions:**
- Cannot access admin panels
- Cannot manage other users
- Cannot modify platform settings
- Cannot access system data

**Database:** `users.role = 'member'`

### Main Admin

**Description:** Administrative staff with delegated permissions

**Access:**
- Operations dashboard (`/operations`)
- Team management
- Granular permissions based on assigned permissions array
- Department-specific access
- Audit logging for all actions

**Restrictions:**
- Cannot promote to Super Admin
- Cannot modify their own permissions
- Cannot access Super Admin-only features
- Cannot bypass permission checks

**Database:** 
- `users.role = 'main_admin'`
- `main_admins` table for additional metadata

**Session Expiration:** 8 hours

### Super Admin

**Description:** Full system administrator

**Access:**
- Complete system access
- All admin panels (`/admin`)
- User management
- Team management (can manage Main Admins)
- Platform settings
- Payment management
- Content management
- AI agent management
- Studio management
- System configuration
- Audit logs

**Restrictions:**
- None (full access)

**Database:** `users.role = 'super_admin'`

**Session Expiration:** 8 hours

## MAIN ADMIN PERMISSIONS

### Permission Structure

**Storage:** `main_admins.permissions` (TEXT[])

**Available Permissions:**

| Permission | Description |
|------------|-------------|
| `people.read` | View user list and details |
| `people.write` | Create, update, deactivate users |
| `people.delete` | Delete users |
| `payments.read` | View payment records |
| `payments.verify` | Verify payments |
| `payments.refund` | Process refunds |
| `memberships.read` | View memberships |
| `memberships.write` | Modify memberships |
| `programs.read` | View training programs |
| `programs.write` | Create/edit programs |
| `programs.delete` | Delete programs |
| `content.read` | View content (videos, resources) |
| `content.write` | Upload/edit content |
| `content.delete` | Delete content |
| `agents.read` | View AI agents |
| `agents.write` | Create/edit agents |
| `agents.delete` | Delete agents |
| `studio.read` | View studio data |
| `studio.write` | Modify studio settings |
| `notifications.read` | View notifications |
| `notifications.write` | Create notifications |
| `campaigns.read` | View email campaigns |
| `campaigns.write` | Create/edit campaigns |
| `cms.read` | View CMS content |
| `cms.write` | Edit CMS content |
| `audit.read` | View audit logs |
| `team.read` | View team members |
| `team.write` | Invite/manage team members |

### Department Assignments

**Storage:** `main_admins.departments` (TEXT[])

**Available Departments:**

| Department | Description |
|------------|-------------|
| `support` | Customer support |
| `content` | Content management |
| `sales` | Sales and payments |
| `technical` | Technical operations |
| `marketing` | Marketing and campaigns |

### Main Admin Status

**Storage:** `main_admins.status` (TEXT)

**Status Values:**

| Status | Description |
|--------|-------------|
| `invited` | Invitation sent, not yet accepted |
| `active` | Active and can access |
| `suspended` | Temporarily suspended |
| `revoked` | Access revoked |

### Main Admin Invitation

**Flow:**

1. Super Admin creates invitation
2. Invitation hash generated
3. Invitation link sent via email
4. Link includes hash and expiry
5. Main Admin accepts invitation
6. Password set
4. Status changed to `active`

**Storage:**
- `main_admins.invitation_hash` - Unique hash for invitation
- `main_admins.invitation_until` - Invitation expiry timestamp

### Main Admin Login

**Security Features:**

- Login hash for additional verification
- Login expiry timestamp
- Attempt tracking
- Account lockout after failed attempts

**Storage:**
- `main_admins.login_hash` - Login verification hash
- `main_admins.login_until` - Login hash expiry
- `main_admins.attempts` - Failed login attempts

## AUTHORIZATION ENFORCEMENT

### Backend Middleware

**File:** `server/src/middleware/auth.js`

**Middleware Functions:**

#### requireAuth

**Purpose:** Require authenticated user (any role)

**Usage:**
```javascript
app.get('/api/member', requireAuth, (req, res) => {
  // req.user is available
});
```

#### optionalAuth

**Purpose:** Optional authentication (guest access allowed)

**Usage:**
```javascript
app.get('/api/public/features', optionalAuth, (req, res) => {
  // req.user may be null
});
```

#### requireSuperAdmin

**Purpose:** Require Super Admin role

**Usage:**
```javascript
app.get('/api/admin/people', requireSuperAdmin, (req, res) => {
  // req.user.role === 'super_admin'
});
```

**Audit Logging:** Main Admin attempts to access Super Admin endpoints are logged

### Main Admin Permission Checks

**File:** `server/src/services/main-admin.js`

**Function:** `hasPermission(userId, permission)`

**Logic:**
1. Check if user is Main Admin
2. Check if user is active
3. Check if permission is in permissions array
4. Return true/false

**Usage:**
```javascript
if (!hasPermission(req.user.id, 'people.write')) {
  return forbidden('You do not have permission to perform this action');
}
```

### Department-Based Access

**Function:** `inDepartment(userId, department)`

**Logic:**
1. Check if user is Main Admin
2. Check if department is in departments array
3. Return true/false

**Usage:**
```javascript
if (!inDepartment(req.user.id, 'support')) {
  return forbidden('This feature is restricted to the support department');
}
```

## ROLE-BASED ROUTE PROTECTION

### Member Routes

**Protected by:** `requireAuth` middleware

**Additional Checks:**
- Membership tier verification for content access
- Subscription verification for agent access
- Plan verification for studio features

**Example:**
```javascript
app.get('/api/member/programs', requireAuth, async (req, res) => {
  // req.user is available
  // Additional tier checks in handler
});
```

### Main Admin Routes

**Protected by:** `requireAuth` + permission checks

**File:** `server/src/routes/main-admin.js`

**Example:**
```javascript
app.get('/api/main-admin/team', requireAuth, async (req, res) => {
  if (req.user.role !== 'main_admin') {
    return forbidden('Main Admin access only');
  }
  // Permission checks in handler
});
```

### Super Admin Routes

**Protected by:** `requireSuperAdmin` middleware

**File:** `server/src/routes/admin.js`

**Example:**
```javascript
app.get('/api/admin/people', requireSuperAdmin, async (req, res) => {
  // req.user.role === 'super_admin'
  // No additional checks needed
});
```

## AUDIT LOGGING

### Audit Log Storage

**Table:** `audit_logs`

**Columns:**
- `id` (UUID) - Primary key
- `actor_id` (UUID) - Foreign key to users
- `actor_email` (TEXT) - Actor email
- `action` (TEXT) - Action performed
- `entity_type` (TEXT) - Type of entity affected
- `entity_id` (TEXT) - ID of entity affected
- `details` (JSONB) - Additional details
- `ip_address` (TEXT) - IP address
- `created_at` (TIMESTAMPTZ) - Timestamp

### Audit Service

**File:** `server/src/services/audit.js`

**Function:** `audit(req, action, entityType, entityId, details)`

**Usage:**
```javascript
await audit(req, 'user.update', 'user', userId, {
  changes: { field: 'old -> new' }
});
```

### Audited Actions

**Super Admin Actions:**
- User creation/update/deletion
- Payment verification/refund
- Membership changes
- Program changes
- Content changes
- Agent changes
- Platform settings changes

**Main Admin Actions:**
- Team management
- Permissioned operations
- Department-specific operations

**Member Actions:**
- Profile updates
- Document uploads
- Agent executions
- Plugin connections

## FRONTEND ROUTE GUARDS

### Route Protection

**File:** `client/src/App.jsx`

**Implementation:**
```javascript
<Route path="/admin/*" element={
  <RequireAuth role="super_admin">
    <AdminLayout />
  </RequireAuth>
} />
<Route path="/operations/*" element={
  <RequireAuth role="main_admin">
    <AdminLayout />
  </RequireAuth>
} />
<Route path="/dashboard/*" element={
  <RequireAuth role="member">
    <MemberLayout />
  </RequireAuth>
} />
```

**Note:** Frontend guards are for UX only. Backend enforces actual authorization.

### Home Path Logic

**File:** `client/src/lib/auth.jsx`

**Function:** `homePathFor(user)`

**Logic:**
```javascript
if (!user) return '/login';
if (user.role === 'super_admin') return '/admin';
if (user.role === 'main_admin') return '/operations';
// Member routing based on onboarding step
```

## PERMISSION VERIFICATION FLOW

### API Request Flow

1. **Request arrives**
2. **JWT token extracted** from Authorization header
3. **Token verified** with JWT_SECRET
4. **User loaded** from database
5. **Token version checked** against user's current token_version
6. **Session validated** (if session_id present)
7. **Role checked** for route access
8. **Permissions checked** (if Main Admin)
9. **Request processed**
10. **Response returned**

### MCP Token Flow

1. **Request arrives** with bearer token
2. **Token verified** with MCP_TOKEN_SECRET
3. **Resource binding checked** (endpoint match)
4. **Account version checked**
5. **Connection loaded** from database
6. **User loaded** from connection
7. **Scopes checked** for requested operation
8. **Request processed**
9. **Response returned**

## SECURITY CONSIDERATIONS

### Token Security

- JWT tokens signed with HMAC-SHA256
- JWT_SECRET minimum 32 characters in production
- Token version allows revocation of all tokens
- Session tracking for additional security
- Main Admin sessions expire after 8 hours

### Password Security

- Hashed with bcrypt (12 rounds)
- Never stored in plain text
- Never logged or exposed
- Password reset via email tokens

### Permission Escalation Prevention

- Main Admin cannot promote to Super Admin
- Main Admin cannot modify their own permissions
- Super Admin cannot be created via API
- Super Admin creation requires database access

### Audit Trail

- All sensitive operations logged
- Actor identification
- IP address tracking
- Timestamp recording
- Details preservation

### Session Security

- Session ID included in token
- Sessions can be revoked individually
- Token version increment revokes all sessions
- Last seen tracking for active sessions
- Session expiry enforced

## PERMISSION MATRIX

### Feature Access by Role

| Feature | Member | Main Admin | Super Admin |
|---------|--------|------------|-------------|
| Personal Dashboard | ✓ | ✓ | ✓ |
| Business Brain | ✓ | ✓ | ✓ |
| Agent Marketplace | ✓ | ✓ | ✓ |
| Agent Subscriptions | ✓ | ✓ | ✓ |
| Plugin Connections | ✓ | ✓ | ✓ |
| Training Content | ✓ (tier-based) | ✓ | ✓ |
| Video Lessons | ✓ (tier-based) | ✓ | ✓ |
| Live Sessions | ✓ (tier-based) | ✓ | ✓ |
| Notifications | ✓ | ✓ | ✓ |
| Profile Settings | ✓ | ✓ | ✓ |
| Operations Dashboard | ✗ | ✓ | ✓ |
| Team Management | ✗ | ✓ | ✓ |
| Admin Dashboard | ✗ | ✗ | ✓ |
| User Management | ✗ | permission-based | ✓ |
| Payment Management | ✗ | permission-based | ✓ |
| Content Management | ✗ | permission-based | ✓ |
| Agent Management | ✗ | permission-based | ✓ |
| Studio Management | ✗ | permission-based | ✓ |
| Platform Settings | ✗ | ✗ | ✓ |
| Audit Logs | ✗ | permission-based | ✓ |

## MAIN ADMIN TEAM MANAGEMENT

### Invitation Flow

1. Super Admin initiates invitation
2. Email address provided
3. Permissions array selected
4. Departments selected
5. Invitation hash generated
6. Invitation expiry set (default: 7 days)
7. Email sent with invitation link
8. Main Admin clicks link
9. Sets password
10. Status changed to `active`

### Team Member Management

**Operations:**
- Invite new team member
- Update permissions
- Update departments
- Suspend team member
- Activate suspended member
- Revoke access
- View team activity

**Restrictions:**
- Cannot modify own permissions
- Cannot suspend/activate self
- Cannot promote to Super Admin
- Requires `team.write` permission

## ROLE TRANSITION

### Member to Main Admin

**Process:**
1. Super Admin creates Main Admin invitation
2. Member accepts invitation
3. User role changed to `main_admin`
4. Main Admin record created
5. Permissions assigned
6. Departments assigned

### Main Admin to Member

**Process:**
1. Super Admin revokes Main Admin access
2. Main Admin record status set to `revoked`
3. User role can be changed to `member`
4. All sessions invalidated (token version increment)

### Main Admin to Super Admin

**Restriction:** NOT ALLOWED

Super Admin can only be created via direct database manipulation or initial setup.

## ERROR HANDLING

### Unauthorized Access

**Response:** 401 Unauthorized

```json
{
  "error": "Your session has expired. Please log in again."
}
```

### Forbidden Access

**Response:** 403 Forbidden

```json
{
  "error": "You do not have permission to perform this action.",
  "details": {
    "required_permission": "people.write",
    "your_permissions": ["people.read"]
  }
}
```

### Role Mismatch

**Response:** 403 Forbidden

```json
{
  "error": "This feature is restricted to Super Admins."
}
```

## BEST PRACTICES

### For Developers

1. **Always use middleware** - Don't manually check roles
2. **Check permissions** - Use permission arrays for Main Admins
3. **Log sensitive operations** - Use audit service
4. **Validate on backend** - Frontend guards are UX only
5. **Use transactions** - For multi-step operations
6. **Handle errors gracefully** - Don't expose internal details

### For Super Admins

1. **Principle of least privilege** - Grant minimum required permissions
2. **Regular audits** - Review Main Admin permissions regularly
3. **Revoke access promptly** - When team member leaves
4. **Monitor audit logs** - Review suspicious activity
5. **Use departments** - Organize team by function
6. **Document permissions** - Keep permission matrix updated

### For Main Admins

1. **Stay within permissions** - Don't attempt unauthorized actions
2. **Report issues** - Escalate permission needs
3. **Follow procedures** - Use approved workflows
4. **Protect credentials** - Don't share login details
5. **Report suspicious activity** - Security awareness
