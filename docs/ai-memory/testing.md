# Testing - Ghost Offers Studio

## Test Location

**Directory:** `server/test/`

**Framework:** Node.js built-in test runner (node:test)

## Running Tests

### Run All Tests

```bash
cd server
npm test
```

### Run Specific Test File

```bash
cd server
node test --test test/specific-file.test.js
```

### Run with Coverage

```bash
cd server
node --test --experimental-test-coverage
```

## Test Suites

### API Integration Tests

**File:** `server/test/api.test.js`

**Test Count:** 164 passing

**Coverage:**
- Authentication (login, register, sessions)
- Member operations
- Admin operations
- Payment operations
- AI operations
- MCP operations

### Document Extraction Tests

**File:** `server/test/brain-extract.test.js`

**Purpose:** Test document text extraction

**Test Cases:**
- PDF text extraction
- DOCX text extraction
- XLSX text extraction
- CSV parsing
- TXT parsing
- Markdown parsing
- JSON parsing

### Agent Repository Tests

**File:** `server/test/agent-repo.test.js`

**Purpose:** Test agent repository operations

**Test Cases:**
- Agent creation
- Agent updates
- Agent deletion
- Folder operations
- Questionnaire operations
- File operations
- Access control

### Agent Memory Tests

**File:** `server/test/agent-memory.test.js`

**Purpose:** Test agent memory system

**Test Cases:**
- Memory storage
- Memory retrieval
- Memory deletion
- Shared brain
- Conversation history

### Workspace Tests

**File:** `server/test/workspace.test.js`

**Purpose:** Test workspace operations

**Test Cases:**
- Plan purchase
- Pass activation
- Token reservation
- Token settlement
- Token recovery
- Ledger operations
- Plugin connections
- MCP access

### MCP Tests

**File:** `server/test/mcp.test.js`

**Purpose:** Test MCP OAuth integration

**Test Cases:**
- OAuth authorization
- Token exchange
- Token refresh
- Token revocation
- Resource binding
- Scope validation

### Payments Tests

**File:** `server/test/payments.test.js`

**Purpose:** Test payment operations

**Test Cases:**
- Payment initialization
- Payment verification
- Webhook processing
- Refund processing
- Duplicate prevention
- Signature verification

### Plans Tests

**File:** `server/test/plans.test.js`

**Purpose:** Test subscription plans

**Test Cases:**
- Plan creation
- Plan updates
- Plan deletion
- Plan assignment
- Agent linking
- Bundle access

### Main Admin Tests

**File:** `server/test/main-admin.test.js`

**Purpose:** Test Main Admin operations

**Test Cases:**
- Team invitation
- Team management
- Permission checks
- Department access
- Login attempts
- Account lockout

### Browser Tests

**File:** `server/test/browser.test.js`

**Purpose:** Test browser-related operations

**Test Cases:**
- PWA installation
- Push notification prompts
- Service worker registration

### Migration Replay Tests

**File:** `server/test/migrate.test.js`

**Purpose:** Test database migrations

**Test Cases:**
- Schema application
- Platform extension
- Management extension
- Token system
- Default data insertion
- Idempotency

## Test Coverage

**Estimated Coverage:** ~70%

**Well Covered:**
- API endpoints
- Database operations
- Authentication
- Payments
- AI operations

**Needs Coverage:**
- Frontend components
- Error handling
- Edge cases
- Security scenarios

## Manual Testing Procedures

### Authentication Testing

1. Navigate to `/register`
2. Enter email, password, full name, WhatsApp
3. Submit form
4. Verify account created
5. Verify auto-login
6. Verify onboarding flow

### Payment Testing

1. Navigate to upgrade page
2. Select tier
3. Click "Upgrade"
4. Verify Paystack checkout opens
5. Complete payment
6. Verify payment verified
7. Verify membership activated

### AI Agent Testing

1. Navigate to agent marketplace
2. Select agent
3. Click "Subscribe"
4. Complete payment
5. Verify subscription created
6. Complete questionnaire
7. Execute agent
8. Verify result displayed

### Business Brain Testing

1. Navigate to Business Brain
2. Click "Upload Document"
3. Select file
4. Upload file
5. Verify document queued
6. Verify document processed
7. Verify document indexed

### MCP Testing

1. Navigate to MCP settings
2. Click "Connect ChatGPT"
3. Authorize via OAuth
4. Verify connection created
5. Test agent execution via ChatGPT

## Pre-Deployment Verification

### Backend

- [ ] All tests passing
- [ ] No console errors
- [ ] No unhandled exceptions
- [ ] Database migrations applied
- [ ] Environment variables set
- [ ] API endpoints responding
- [ ] Webhook endpoints accessible
- [ ] Rate limiting configured
- [ ] CORS configured correctly
- [ ] SSL/TLS enabled

### Frontend

- [ ] Build succeeds
- [ ] No console errors
- [ ] All routes accessible
- [ ] API calls working
- [ ] Authentication working
- [ ] Responsive design
- [ ] PWA manifest valid
- [ ] Service worker registered
- [ ] Environment variables set
- [ ] No broken links

### Integrations

- [ ] Paystack configured
- [ ] Resend configured
- [ ] OneSignal configured
- [ ] Cloudinary configured
- [ ] AI providers configured
- [ ] OAuth providers configured
- [ ] Webhook URLs configured
- [ ] Redirect URIs configured

### Database

- [ ] RLS policies enabled
- [ ] Indexes created
- [ ] Triggers working
- [ ] Functions working
- [ ] Default data inserted
- [ ] Connection pooling configured
- [ ] Backup enabled

## Known Testing Gaps

- No frontend component tests
- No E2E tests
- No performance tests
- No security tests
- No accessibility tests

## Recommended Improvements

### High Priority

1. Add frontend component tests (React Testing Library)
2. Add E2E tests (Playwright or Cypress)
3. Implement CI/CD pipeline (GitHub Actions)

### Medium Priority

1. Performance testing (k6)
2. Security testing (OWASP ZAP)
3. Accessibility testing (axe-core)

### Low Priority

1. Visual regression testing (Percy)
2. API contract testing (OpenAPI validation)
3. A/B testing framework (feature flags)
