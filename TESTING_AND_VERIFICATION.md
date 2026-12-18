# TESTING_AND_VERIFICATION.md - Complete Testing and Verification Documentation

## OVERVIEW

Ghost Offers Studio has a comprehensive test suite covering API integration, database operations, authentication, payments, AI systems, and more. This document covers all test suites, test procedures, and verification steps.

## TEST STRUCTURE

### Test Location

**Directory:** `server/test/`

**Test Framework:** Node.js built-in test runner (node:test)

**Test Database:** Separate test database (configured via environment)

## RUNNING TESTS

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

## TEST SUITES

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

**Key Test Cases:**
- User registration
- User login
- Session management
- JWT token verification
- Role-based access control
- Payment initialization
- Payment verification
- Agent subscription
- Agent execution
- Brain operations
- Plugin connections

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

**Status:** Implemented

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

**Status:** Implemented

### Agent Memory Tests

**File:** `server/test/agent-memory.test.js`

**Purpose:** Test agent memory system

**Test Cases:**
- Memory storage
- Memory retrieval
- Memory deletion
- Shared brain
- Conversation history

**Status:** Implemented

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

**Status:** Implemented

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

**Status:** Implemented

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

**Status:** Implemented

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

**Status:** Implemented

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

**Status:** Implemented

### Browser Tests

**File:** `server/test/browser.test.js`

**Purpose:** Test browser-related operations

**Test Cases:**
- PWA installation
- Push notification prompts
- Service worker registration

**Status:** Implemented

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

**Status:** Implemented

## TEST PROCEDURES

### Before Running Tests

1. **Set Up Test Database**
   - Create separate test database
   - Set `DATABASE_URL` to test database
   - Ensure test database is empty

2. **Set Environment Variables**
   - Copy `.env.example` to `.env.test`
   - Set test-specific values
   - Use test API keys (not production)

3. **Run Migrations**
   ```bash
   npm run migrate
   ```

4. **Seed Test Data**
   - Insert test users
   - Insert test plans
   - Insert test agents
   - Insert test payments

### After Running Tests

1. **Review Test Results**
   - Check for failed tests
   - Review error messages
   - Identify failing assertions

2. **Clean Up Test Database**
   - Drop test data
   - Reset sequences
   - Prepare for next run

## MANUAL TESTING PROCEDURES

### Authentication Testing

**Test Registration:**
1. Navigate to `/register`
2. Enter email, password, full name, WhatsApp
3. Submit form
4. Verify account created
5. Verify auto-login
6. Verify onboarding flow

**Test Login:**
1. Navigate to `/login`
2. Enter email and password
3. Submit form
4. Verify login success
5. Verify JWT token in localStorage
6. Verify redirect to dashboard

**Test Logout:**
1. Click logout button
2. Verify JWT token removed
3. Verify redirect to login
4. Verify session revoked

**Test Password Reset:**
1. Click "Forgot password"
2. Enter email
3. Submit form
4. Check email for reset link
5. Click reset link
6. Enter new password
7. Verify password changed

### Payment Testing

**Test Payment Initialization:**
1. Navigate to upgrade page
2. Select tier
3. Click "Upgrade"
4. Verify Paystack checkout opens
5. Verify amount is correct
6. Verify currency is correct

**Test Payment Completion:**
1. Complete Paystack payment
2. Verify redirect back to app
3. Verify payment verified
4. Verify membership activated
5. Verify agent assignments

**Test Payment Webhook:**
1. Use Paystack webhook tester
2. Send test webhook
3. Verify signature verification
4. Verify payment status update
5. Verify membership activation

### AI Agent Testing

**Test Agent Subscription:**
1. Navigate to agent marketplace
2. Select agent
3. Click "Subscribe"
4. Complete payment (if required)
5. Verify subscription created
6. Verify questionnaire displayed

**Test Agent Setup:**
1. Complete questionnaire
2. Upload required files
3. Configure settings
4. Save configuration
5. Verify agent ready

**Test Agent Execution:**
1. Navigate to agent
2. Enter prompt
3. Submit execution
4. Verify execution queued
5. Verify execution running
6. Verify execution completed
7. Verify result displayed

**Test BYOK:**
1. Navigate to agent settings
2. Enter API key
3. Save configuration
4. Execute agent
5. Verify BYOK key used
6. Verify cost tracked

### Business Brain Testing

**Test Document Upload:**
1. Navigate to Business Brain
2. Click "Upload Document"
3. Select file (PDF, DOCX, etc.)
4. Upload file
5. Verify document queued
6. Verify document processed
7. Verify document indexed

**Test Brain Search:**
1. Enter search query
2. Submit search
3. Verify results displayed
4. Verify relevance ranking
5. Click result
6. Verify document displayed

**Test Memory:**
1. Navigate to agent memory
2. Add memory entry
3. Save entry
4. Verify entry stored
5. Retrieve entry
6. Verify value correct

### MCP Testing

**Test ChatGPT Integration:**
1. Navigate to MCP settings
2. Click "Connect ChatGPT"
3. Authorize via OAuth
4. Verify connection created
5. Test agent execution via ChatGPT
6. Verify MCP tools available

**Test Claude Integration:**
1. Navigate to MCP settings
2. Click "Connect Claude"
3. Authorize via OAuth
4. Verify connection created
5. Test agent execution via Claude
6. Verify MCP tools available

### Plugin Testing

**Test Google Integration:**
1. Navigate to plugins
2. Click "Connect Google"
3. Authorize via OAuth
4. Verify connection created
5. Grant access to agent
6. Test plugin operation

**Test GitHub Integration:**
1. Navigate to plugins
2. Click "Connect GitHub"
3. Authorize via OAuth
4. Verify connection created
5. Grant access to agent
6. Test plugin operation

### Email Testing

**Test Transactional Email:**
1. Trigger transactional email (registration, payment)
2. Check email inbox
3. Verify email received
4. Verify content correct
5. Verify links work

**Test Campaign Email:**
1. Create email campaign
2. Schedule campaign
3. Wait for send time
4. Check email inbox
5. Verify email received
6. Verify delivery tracking

### Push Notification Testing

**Test Notification Sending:**
1. Enable push notifications in browser
2. Trigger notification
3. Verify notification displayed
4. Click notification
5. Verify redirect correct

**Test Push Settings:**
1. Navigate to push settings
2. Configure categories
3. Save settings
4. Trigger notification
5. Verify category filtering works

## VERIFICATION CHECKLISTS

### Pre-Deployment Verification

**Backend:**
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

**Frontend:**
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

**Integrations:**
- [ ] Paystack configured
- [ ] Resend configured
- [ ] OneSignal configured
- [ ] Cloudinary configured
- [ ] AI providers configured
- [ ] OAuth providers configured
- [ ] Webhook URLs configured
- [ ] Redirect URIs configured

**Database:**
- [ ] RLS policies enabled
- [ ] Indexes created
- [ ] Triggers working
- [ ] Functions working
- [ ] Default data inserted
- [ ] Connection pooling configured
- [ ] Backup enabled

### Post-Deployment Verification

**Backend:**
- [ ] Server starts successfully
- [ ] Health check passes
- [ ] Database connection works
- [ ] API endpoints accessible
- [ ] Webhooks receiving events
- [ ] Scheduler running
- [ ] Agent worker running
- [ ] No error logs

**Frontend:**
- [ ] Site loads
- [ ] Login works
- [ ] Registration works
- [ ] Dashboard loads
- [ ] API calls working
- [ ] No console errors
- [ ] PWA installable

**Integrations:**
- [ ] Payments processing
- [ ] Emails sending
- [ ] Push notifications sending
- [ ] File uploads working
- [ ] AI agents executing
- [ ] MCP connections working
- [ ] Plugin connections working

## TEST DATA MANAGEMENT

### Test Users

**Member User:**
- Email: test-member@example.com
- Password: TestPassword123!
- Role: member
- Tier: free

**VIP User:**
- Email: test-vip@example.com
- Password: TestPassword123!
- Role: member
- Tier: vip

**VVIP User:**
- Email: test-vvip@example.com
- Password: TestPassword123!
- Role: member
- Tier: vvip

**Main Admin:**
- Email: test-admin@example.com
- Password: TestPassword123!
- Role: main_admin
- Permissions: all

**Super Admin:**
- Email: test-super@example.com
- Password: TestPassword123!
- Role: super_admin

### Test Payments

**Test Payment:**
- Reference: test_payment_001
- Amount: 50000 kobo
- Currency: NGN
- Status: success

### Test Agents

**Test Agent:**
- Slug: test-agent
- Name: Test Agent
- Status: published
- Price: 0 (free)

## CONTINUOUS INTEGRATION

### GitHub Actions (Not Implemented)

**Status:** NOT IMPLEMENTED

**Planned CI Pipeline:**
1. On push to main:
   - Run all tests
   - Build frontend
   - Deploy to staging

2. On pull request:
   - Run all tests
   - Run linter
   - Check coverage

3. On tag:
   - Run all tests
   - Build frontend
   - Deploy to production

### Manual CI Process

**Current Process:**
1. Developer runs tests locally
2. Developer creates pull request
3. Reviewer reviews code
4. Reviewer runs tests locally
5. Merge to main
6. Deploy to production

## TEST COVERAGE

### Current Coverage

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

### Coverage Goals

**Target:** 80%+ coverage

**Priority Areas:**
- Critical paths (payments, auth)
- Security (RLS, permissions)
- AI operations (execution, billing)
- Error handling

## PERFORMANCE TESTING

### Load Testing

**Status:** NOT PERFORMED

**Planned Tools:**
- k6
- Artillery
- Apache JMeter

**Test Scenarios:**
- Concurrent user registration
- Concurrent payment processing
- Concurrent agent execution
- Database query performance

### Database Performance

**Status:** NOT PERFORMED

**Planned Tests:**
- Query performance analysis
- Index effectiveness
- Connection pool sizing
- Query optimization

## SECURITY TESTING

### Penetration Testing

**Status:** NOT PERFORMED

**Planned Tests:**
- SQL injection attempts
- XSS attempts
- CSRF attempts
- Authentication bypass
- Authorization bypass

### Vulnerability Scanning

**Status:** NOT PERFORMED

**Planned Tools:**
- OWASP ZAP
- npm audit
- Snyk

## BROWSER COMPATIBILITY

**Supported Browsers:**
- Chrome (latest)
- Firefox (latest)
- Safari (latest)
- Edge (latest)

**Testing Status:** Manual testing only

**Automated Testing:** Not implemented (Playwright, Cypress)

## MOBILE TESTING

**Supported Platforms:**
- iOS (Safari)
- Android (Chrome)

**Testing Status:** Manual testing only

**Responsive Design:** Tested on various screen sizes

## ACCESSIBILITY TESTING

**Status:** NOT PERFORMED

**Planned Tests:**
- WCAG 2.1 AA compliance
- Screen reader testing
- Keyboard navigation
- Color contrast

## TROUBLESHOOTING TESTS

### Test Database Connection Failed

**Solution:**
1. Verify `DATABASE_URL` is correct
2. Verify database is running
3. Check network connectivity
4. Verify SSL settings

### Test Timeout

**Solution:**
1. Increase test timeout
2. Check for infinite loops
3. Check for blocking operations
4. Optimize slow queries

### Test Isolation Failed

**Solution:**
1. Ensure each test cleans up
2. Use transactions for rollback
3. Use unique test data
4. Reset sequences

## BEST PRACTICES

### Writing Tests

1. **Test one thing per test** - Keep tests focused
2. **Use descriptive names** - Explain what is being tested
3. **Arrange-Act-Assert** - Structure tests clearly
4. **Test edge cases** - Don't just test happy path
5. **Test error handling** - Test failure scenarios
6. **Mock external services** - Don't depend on external APIs
7. **Use test database** - Don't use production data
8. **Clean up after tests** - Reset state
9. **Keep tests fast** - Avoid slow operations
10. **Document complex tests** - Explain test logic

### Test Maintenance

1. **Update tests with code** - Keep tests in sync
2. **Fix broken tests** - Don't ignore failures
3. **Refactor tests** - Keep them maintainable
4. **Remove obsolete tests** - Delete unused tests
5. **Add tests for bugs** - Prevent regression

## TEST REPORTING

### Test Results

**Current Status:** 164 passing tests

**Test Report Location:** Console output

**Future Enhancement:** HTML test reports

### Coverage Reports

**Current Status:** Not generated

**Future Enhancement:** Coverage reports with HTML output

## RECOMMENDED IMPROVEMENTS

### High Priority

1. **Add frontend component tests** - React Testing Library
2. **Add E2E tests** - Playwright or Cypress
3. **Implement CI/CD** - GitHub Actions
4. **Add coverage reporting** - Istanbul/nyc

### Medium Priority

1. **Performance testing** - Load testing with k6
2. **Security testing** - OWASP ZAP
3. **Accessibility testing** - axe-core
4. **Browser automation** - Playwright

### Low Priority

1. **Visual regression testing** - Percy
2. **API contract testing** - OpenAPI validation
3. **Chaos testing** - Fault injection
4. **A/B testing framework** - Feature flags
