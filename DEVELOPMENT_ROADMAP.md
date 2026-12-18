# DEVELOPMENT_ROADMAP.md - Prioritized Development Phases

## OVERVIEW

This roadmap outlines the planned development phases for Ghost Offers Studio, prioritized by business impact and technical dependencies. The project is currently at ~75% completion with core systems implemented.

## PHASE 1: AUTOMATION & RENEWALS (HIGH PRIORITY)

### Objective

Implement automatic renewal systems for memberships and agent subscriptions to reduce churn and improve revenue predictability.

### Tasks

#### 1.1 Membership Auto-Renewals

**Status:** NOT IMPLEMENTED

**Requirements:**
- Paystack subscription integration for VIP tier
- Automatic payment processing on renewal
- Renewal notifications (7 days, 3 days, 1 day before)
- Failed renewal handling with retry logic
- Dunning process for failed payments
- Grace period for failed renewals

**Database Changes:**
- Add `auto_renew` flag to `memberships`
- Add `next_renewal_at` timestamp
- Add `renewal_attempts` counter

**Backend Changes:**
- Create renewal scheduler
- Implement Paystack subscription management
- Add renewal notification service
- Implement dunning logic

**Frontend Changes:**
- Add auto-renew toggle in membership settings
- Display renewal date
- Add renewal history

**Estimated Effort:** 2 weeks

#### 1.2 Agent Subscription Auto-Renewals

**Status:** PARTIALLY IMPLEMENTED

**Requirements:**
- Paystack subscription integration for agent subscriptions
- Automatic payment processing on renewal
- Renewal notifications
- Failed renewal handling
- Usage limit reset on renewal

**Database Changes:**
- Add `auto_renew` flag to `ai_agent_subscriptions`
- Add `next_renewal_at` timestamp

**Backend Changes:**
- Extend renewal scheduler for agent subscriptions
- Implement usage limit reset logic

**Estimated Effort:** 1 week

#### 1.3 Dunning Process

**Status:** NOT IMPLEMENTED

**Requirements:**
- Retry failed payments (3 attempts)
- Retry schedule (immediate, 3 days, 7 days)
- Notification on each retry
- Account suspension after final failure
- Manual retry option

**Backend Changes:**
- Implement dunning service
- Add retry scheduler
- Implement suspension logic

**Estimated Effort:** 1 week

### Dependencies

- Paystack subscription API
- Notification system (already implemented)

### Success Criteria

- Automatic renewals working for memberships
- Automatic renewals working for agent subscriptions
- Dunning process reducing involuntary churn
- Renewal notifications sent correctly

---

## PHASE 2: THREE-TIER MODEL ASSIGNMENT (HIGH PRIORITY)

### Objective

Implement three-tier AI model assignment based on workspace plan (DeepSeek Flash for Basic, Qwen Plus for Pro, Claude for Premium).

### Tasks

#### 2.1 Model Configuration

**Status:** DATABASE SUPPORT EXISTS, NO IMPLEMENTATION

**Requirements:**
- Add DeepSeek Flash model to `studio_models`
- Add Qwen Plus model to `studio_models`
- Configure Claude models for premium
- Set `premium` flag appropriately
- Configure `backend_model` flag

**Database Changes:**
- Insert DeepSeek Flash model
- Insert Qwen Plus model
- Update Claude model configuration

**Estimated Effort:** 2 days

#### 2.2 Plan-Model Assignment

**Status:** NOT IMPLEMENTED

**Requirements:**
- Update `studio_plans` with `backend_model` flag
- Configure Basic plan for DeepSeek Flash
- Configure Pro plan for Qwen Plus
- Configure Premium plan for Claude
- Add fallback logic for BYOK

**Database Changes:**
- Update `studio_plans` rows

**Backend Changes:**
- Implement model selection based on plan
- Add fallback logic
- Update `ai-provider.js` model selection

**Estimated Effort:** 3 days

#### 2.3 Agent Configuration

**Status:** NOT IMPLEMENTED

**Requirements:**
- Update agent execution to respect plan model assignment
- Allow BYOK override
- Display available models in UI
- Add model selection in agent settings

**Backend Changes:**
- Update agent execution logic
- Add model availability endpoint

**Frontend Changes:**
- Add model selection UI
- Display current model

**Estimated Effort:** 3 days

### Dependencies

- AI model gateway (already implemented)
- Studio plans (already implemented)

### Success Criteria

- Basic plans use DeepSeek Flash
- Pro plans use Qwen Plus
- Premium plans use Claude
- BYOK override works correctly
- UI displays correct models

---

## PHASE 3: AFFILIATE PROGRAMME (MEDIUM PRIORITY)

### Objective

Implement affiliate programme to drive customer acquisition through referrals.

### Tasks

#### 3.1 Affiliate Registration

**Status:** NOT IMPLEMENTED

**Requirements:**
- Affiliate registration form
- Affiliate approval workflow
- Unique affiliate links
- Affiliate dashboard

**Database Changes:**
- Create `affiliates` table
- Create `affiliate_links` table
- Create `affiliate_referrals` table

**Backend Changes:**
- Create affiliate registration service
- Create link generation service
- Create affiliate dashboard API

**Frontend Changes:**
- Create affiliate registration page
- Create affiliate dashboard
- Create referral link display

**Estimated Effort:** 2 weeks

#### 3.2 Referral Tracking

**Status:** NOT IMPLEMENTED

**Requirements:**
- Cookie-based referral tracking
- URL parameter tracking
- Referral attribution window (30 days)
- Multi-touch attribution

**Backend Changes:**
- Implement referral tracking middleware
- Create attribution service

**Frontend Changes:**
- Implement cookie storage
- Implement URL parameter handling

**Estimated Effort:** 1 week

#### 3.3 Commission Calculation

**Status:** NOT IMPLEMENTED

**Requirements:**
- Commission rates (configurable)
- Commission tiers (volume-based)
- Commission calculation on payment
- Commission accrual

**Database Changes:**
- Create `affiliate_commissions` table
- Create `commission_tiers` table

**Backend Changes:**
- Implement commission calculation service
- Integrate with payment webhook

**Estimated Effort:** 1 week

#### 3.4 Withdrawal Management

**Status:** NOT IMPLEMENTED

**Requirements:**
- Withdrawal request form
- Minimum withdrawal amount
- Withdrawal approval workflow
- Bank account integration (Paystack)
- Withdrawal history

**Database Changes:**
- Create `affiliate_withdrawals` table
- Create `affiliate_bank_accounts` table

**Backend Changes:**
- Create withdrawal service
- Integrate with Paystack transfer

**Frontend Changes:**
- Create withdrawal request page
- Create withdrawal history page
- Create bank account management

**Estimated Effort:** 2 weeks

### Dependencies

- Payment system (already implemented)
- User system (already implemented)

### Success Criteria

- Affiliates can register and get links
- Referrals tracked correctly
- Commissions calculated correctly
- Withdrawals processed successfully

---

## PHASE 4: LEGAL MANAGEMENT (MEDIUM PRIORITY)

### Objective

Implement legal management system for policy acceptance tracking and compliance.

### Tasks

#### 4.1 Policy Management

**Status:** NOT IMPLEMENTED

**Requirements:**
- Policy versioning
- Policy editor (Terms of Service, Privacy Policy, Cookie Policy)
- Policy publishing
- Policy history

**Database Changes:**
- Create `legal_policies` table
- Create `legal_policy_versions` table

**Backend Changes:**
- Create policy management service
- Create versioning service

**Frontend Changes:**
- Create policy editor page
- Create policy history page

**Estimated Effort:** 1 week

#### 4.2 Acceptance Tracking

**Status:** NOT IMPLEMENTED

**Requirements:**
- Acceptance prompt on login
- Acceptance tracking per version
- Re-acceptance on policy update
- Acceptance history

**Database Changes:**
- Create `legal_acceptances` table

**Backend Changes:**
- Implement acceptance check middleware
- Create acceptance service

**Frontend Changes:**
- Create acceptance modal
- Display policy text
- Track acceptance

**Estimated Effort:** 1 week

#### 4.3 Cookie Consent

**Status:** NOT IMPLEMENTED

**Requirements:**
- Cookie consent banner
- Cookie category selection
- Cookie preference storage
- GDPR compliance

**Frontend Changes:**
- Create cookie consent banner
- Implement preference storage
- Implement category-based consent

**Estimated Effort:** 3 days

### Dependencies

- User system (already implemented)
- Authentication (already implemented)

### Success Criteria

- Policies can be created and versioned
- Acceptances tracked correctly
- Cookie consent implemented
- GDPR compliance achieved

---

## PHASE 5: PERFORMANCE OPTIMIZATION (MEDIUM PRIORITY)

### Objective

Improve system performance through caching, query optimization, and CDN integration.

### Tasks

#### 5.1 Redis Caching

**Status:** NOT IMPLEMENTED

**Requirements:**
- Redis integration
- Session caching
- API response caching
- Cache invalidation
- Cache warming

**Infrastructure Changes:**
- Deploy Redis instance (Render Redis or external)
- Configure Redis connection

**Backend Changes:**
- Implement Redis client
- Create caching middleware
- Implement cache invalidation logic
- Add cache warming jobs

**Estimated Effort:** 2 weeks

#### 5.2 Query Optimization

**Status:** NOT IMPLEMENTED

**Requirements:**
- Query performance analysis
- Index optimization
- Query refactoring
- N+1 query elimination

**Backend Changes:**
- Analyze slow queries
- Add missing indexes
- Refactor inefficient queries
- Implement query batching

**Estimated Effort:** 1 week

#### 5.3 CDN Integration

**Status:** PARTIAL (Vercel provides CDN)

**Requirements:**
- Static asset CDN
- Image optimization
- Cache headers
- Edge caching

**Infrastructure Changes:**
- Configure CDN (if not using Vercel)
- Configure cache headers

**Estimated Effort:** 3 days

### Dependencies

- None (can be done independently)

### Success Criteria

- Reduced database load
- Faster API responses
- Improved page load times
- Better scalability

---

## PHASE 6: SECURITY ENHANCEMENTS (MEDIUM PRIORITY)

### Objective

Enhance security through 2FA, monitoring, and advanced security features.

### Tasks

#### 6.1 Two-Factor Authentication

**Status:** NOT IMPLEMENTED

**Requirements:**
- TOTP-based 2FA
- SMS backup codes
- 2FA enforcement for admins
- Recovery codes

**Database Changes:**
- Add `two_factor_secret` to `users`
- Add `two_factor_enabled` to `users`
- Add `backup_codes` to `users`

**Backend Changes:**
- Implement TOTP generation
- Implement 2FA verification
- Add 2FA middleware
- Implement recovery codes

**Frontend Changes:**
- Create 2FA setup page
- Create 2FA verification page
- Add QR code display

**Estimated Effort:** 2 weeks

#### 6.2 Security Monitoring

**Status:** NOT IMPLEMENTED

**Requirements:**
- Automated security alerts
- Anomaly detection
- Failed login alerts
- Unusual activity detection
- Integration with security service (optional)

**Backend Changes:**
- Implement monitoring service
- Create alert rules
- Implement anomaly detection
- Integrate with notification system

**Estimated Effort:** 2 weeks

#### 6.3 Intrusion Detection

**Status:** NOT IMPLEMENTED

**Requirements:**
- IP-based blocking
- Rate limit alerts
- SQL injection attempt detection
- XSS attempt detection

**Backend Changes:**
- Implement intrusion detection middleware
- Create blocking rules
- Implement alerting

**Estimated Effort:** 1 week

### Dependencies

- Authentication system (already implemented)
- Notification system (already implemented)

### Success Criteria

- 2FA working for all users
- Security alerts sent correctly
- Intrusion attempts detected
- Suspicious activity blocked

---

## PHASE 7: ADVANCED AI FEATURES (LOW PRIORITY)

### Objective

Implement advanced AI features including streaming, multi-agent collaboration, and advanced tool orchestration.

### Tasks

#### 7.1 Streaming Responses

**Status:** NOT IMPLEMENTED

**Requirements:**
- Server-Sent Events (SSE)
- Real-time token streaming
- Frontend streaming display
- Cancellation support

**Backend Changes:**
- Implement SSE endpoint
- Modify agent execution for streaming
- Add cancellation support

**Frontend Changes:**
- Implement SSE client
- Create streaming display component
- Add stop button

**Estimated Effort:** 2 weeks

#### 7.2 Multi-Agent Collaboration

**Status:** NOT IMPLEMENTED

**Requirements:**
- Agent-to-agent communication
- Workflow orchestration
- Shared context
- Result aggregation

**Database Changes:**
- Add `agent_workflows` table
- Add `agent_collaborations` table

**Backend Changes:**
- Implement workflow engine
- Implement agent communication
- Implement context sharing

**Estimated Effort:** 3 weeks

#### 7.3 Advanced Tool Orchestration

**Status:** PARTIALLY IMPLEMENTED

**Requirements:**
- Tool chaining
- Parallel tool execution
- Tool dependency management
- Error handling and retry

**Backend Changes:**
- Enhance tool execution engine
- Implement tool chaining logic
- Add parallel execution

**Estimated Effort:** 2 weeks

### Dependencies

- AI model gateway (already implemented)
- Agent execution engine (already implemented)

### Success Criteria

- Streaming responses working
- Multi-agent workflows functional
- Advanced tool orchestration working

---

## PHASE 8: USER EXPERIENCE IMPROVEMENTS (LOW PRIORITY)

### Objective

Improve user experience through better UI/UX, mobile optimization, and accessibility.

### Tasks

#### 8.1 Mobile Optimization

**Status:** PARTIAL (responsive design implemented)

**Requirements:**
- Mobile-first design review
- Touch optimization
- Mobile-specific features
- PWA improvements

**Frontend Changes:**
- Review and improve mobile layouts
- Optimize touch targets
- Add mobile-specific features
- Improve PWA manifest

**Estimated Effort:** 2 weeks

#### 8.2 Accessibility

**Status:** NOT IMPLEMENTED

**Requirements:**
- WCAG 2.1 AA compliance
- Screen reader support
- Keyboard navigation
- Color contrast
- ARIA labels

**Frontend Changes:**
- Add ARIA labels
- Improve keyboard navigation
- Fix color contrast
- Test with screen readers

**Estimated Effort:** 2 weeks

#### 8.3 UI/UX Improvements

**Status:** ONGOING

**Requirements:**
- User feedback collection
- A/B testing framework
- Analytics integration
- Performance monitoring

**Frontend Changes:**
- Add feedback widgets
- Implement A/B testing
- Integrate analytics
- Add performance monitoring

**Estimated Effort:** 3 weeks

### Dependencies

- Frontend framework (already implemented)

### Success Criteria

- Mobile experience improved
- Accessibility compliance achieved
- User feedback collected
- Analytics implemented

---

## PHASE 9: TESTING & QUALITY ASSURANCE (LOW PRIORITY)

### Objective

Improve test coverage and implement automated testing pipelines.

### Tasks

#### 9.1 Frontend Component Tests

**Status:** NOT IMPLEMENTED

**Requirements:**
- React Testing Library setup
- Component tests for critical pages
- Snapshot tests
- Test coverage reporting

**Frontend Changes:**
- Set up React Testing Library
- Write component tests
- Configure coverage reporting

**Estimated Effort:** 2 weeks

#### 9.2 E2E Tests

**Status:** NOT IMPLEMENTED

**Requirements:**
- Playwright or Cypress setup
- Critical user flows
- Cross-browser testing
- Visual regression testing

**Frontend Changes:**
- Set up Playwright
- Write E2E tests
- Configure cross-browser testing

**Estimated Effort:** 3 weeks

#### 9.3 CI/CD Pipeline

**Status:** NOT IMPLEMENTED

**Requirements:**
- GitHub Actions setup
- Automated testing on PR
- Automated deployment
- Rollback automation

**Infrastructure Changes:**
- Configure GitHub Actions
- Set up deployment workflows

**Estimated Effort:** 2 weeks

### Dependencies

- Test framework (already implemented for backend)

### Success Criteria

- Frontend tests passing
- E2E tests passing
- CI/CD pipeline working
- Automated deployments

---

## PHASE 10: DISASTER RECOVERY & BACKUPS (LOW PRIORITY)

### Objective

Implement comprehensive disaster recovery and backup procedures.

### Tasks

#### 10.1 Automated Code Backups

**Status:** NOT IMPLEMENTED

**Requirements:**
- External code backup (S3, etc.)
- Automated backup scheduling
- Backup verification
- Restoration procedures

**Infrastructure Changes:**
- Set up external storage
- Configure backup scripts
- Set up monitoring

**Estimated Effort:** 1 week

#### 10.2 Disaster Recovery Plan

**Status:** NOT IMPLEMENTED

**Requirements:**
- Documented recovery procedures
- RTO/RPO targets
- Recovery testing
- Incident response plan

**Documentation Changes:**
- Create disaster recovery document
- Create runbook
- Create incident response plan

**Estimated Effort:** 1 week

### Dependencies

- None (can be done independently)

### Success Criteria

- Automated backups working
- Recovery procedures documented
- Recovery tested successfully

---

## TIMELINE SUMMARY

| Phase | Priority | Estimated Duration | Dependencies |
|-------|----------|-------------------|--------------|
| Phase 1: Automation & Renewals | HIGH | 4 weeks | Paystack API |
| Phase 2: Three-Tier Models | HIGH | 1 week | None |
| Phase 3: Affiliate Programme | MEDIUM | 6 weeks | Payments |
| Phase 4: Legal Management | MEDIUM | 2 weeks | None |
| Phase 5: Performance | MEDIUM | 3 weeks | None |
| Phase 6: Security | MEDIUM | 5 weeks | Notifications |
| Phase 7: Advanced AI | LOW | 7 weeks | AI Gateway |
| Phase 8: UX Improvements | LOW | 7 weeks | None |
| Phase 9: Testing | LOW | 7 weeks | None |
| Phase 10: Disaster Recovery | LOW | 2 weeks | None |

**Total Estimated Duration:** 44 weeks (~10 months)

**Recommended Sequence:**
1. Phase 1 (Automation) - Immediate revenue impact
2. Phase 2 (Models) - Quick win, high value
3. Phase 3 (Affiliates) - Growth driver
4. Phase 4 (Legal) - Compliance requirement
5. Phase 5 (Performance) - Scalability
6. Phase 6 (Security) - Risk mitigation
7. Phases 7-10 - Ongoing improvements

## RISK ASSESSMENT

### High Risk

- **Phase 1 (Automation):** Payment processing errors could cause revenue loss
- **Phase 3 (Affiliates):** Commission calculation errors could cause financial issues

### Medium Risk

- **Phase 5 (Performance):** Caching issues could cause data inconsistency
- **Phase 6 (Security):** 2FA implementation could lock users out

### Low Risk

- **Phase 2 (Models):** Model selection issues have fallback to BYOK
- **Phase 4 (Legal):** Policy changes are non-breaking
- **Phases 7-10:** Improvements, not critical path

## RESOURCE REQUIREMENTS

### Development

- 1-2 Backend Developers
- 1 Frontend Developer
- 1 DevOps Engineer (for Phase 5, 6, 10)

### Infrastructure

- Redis instance (Phase 5)
- External storage for backups (Phase 10)
- Security monitoring service (Phase 6, optional)

### Budget

- Redis: $10-50/month
- External storage: $5-20/month
- Security monitoring: $50-200/month (optional)

## SUCCESS METRICS

### Phase 1
- Reduction in manual renewals by 90%
- Reduction in churn by 20%
- Increase in recurring revenue by 15%

### Phase 2
- 100% of plans use assigned models
- No model selection errors

### Phase 3
- 50 affiliates registered in 3 months
- 20% of new customers from referrals
- 10% revenue from affiliate commissions

### Phase 4
- 100% policy acceptance tracking
- GDPR compliance achieved

### Phase 5
- 50% reduction in database load
- 30% faster API responses
- 20% faster page load times

### Phase 6
- 2FA enabled for 100% of admins
- Security alerts working
- 0 successful intrusions

### Phase 7
- Streaming responses working
- Multi-agent workflows functional

### Phase 8
- Mobile experience score > 90
- Accessibility compliance achieved
- User satisfaction improved

### Phase 9
- 80%+ test coverage
- All E2E tests passing
- CI/CD pipeline working

### Phase 10
- Automated backups working
- Recovery tested successfully
- RTO < 1 hour

## CONCLUSION

This roadmap prioritizes revenue-generating features (automation, affiliates) and risk mitigation (security, legal) while planning for long-term improvements (performance, UX, testing). The timeline is flexible and can be adjusted based on business priorities and resource availability.
