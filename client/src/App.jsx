import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { coursePathFor, homePathFor, useAuth } from './lib/auth';
import { PageLoader } from './components/ui';
import Landing from './pages/Landing';
import { SplashGate } from './lib/splash';
import { pushAvailable } from './lib/push';

// The notification invitation is downloaded only on sites where push is set up.
const PushPrompt = lazy(() => import('./components/PushPrompt'));

// Everything except the landing page is downloaded only when it is opened, so the first visit is fast.
const named = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const authPages = () => import('./pages/Auth');
const onboarding = () => import('./pages/Onboarding');
const memberPages = () => import('./pages/member/MemberPages');
const Unsubscribe = lazy(() => import('./pages/Unsubscribe'));
const Login = named(authPages, 'Login');
const Register = named(authPages, 'Register');
const Welcome = named(onboarding, 'Welcome');
const Membership = named(onboarding, 'Membership');
const ProgramIntro = named(onboarding, 'ProgramIntro');
const VipWelcome = named(onboarding, 'VipWelcome');
const PaymentCallback = named(onboarding, 'PaymentCallback');
const MemberLayout = lazy(() => import('./pages/member/MemberLayout'));
const VideoLessons = lazy(() => import('./pages/member/VideoLessons'));
const FeatureCatalogue = lazy(() => import('./components/FeatureCatalogue'));
const AnnouncementsPage = lazy(() => import('./pages/member/Announcements'));
const YoutubeScheduler = lazy(()=>import('./pages/admin/YoutubeScheduler'));
const Team=lazy(()=>import('./pages/admin/Team'));
const Invitation=lazy(()=>import('./pages/admin/Team').then(m=>({default:m.Invitation})));
const Operations=lazy(()=>import('./pages/admin/Team').then(m=>({default:m.Operations})));
const AdminStudio = lazy(()=>import("./pages/admin/AdminStudio"));
const CommandCentre = lazy(()=>import('./pages/member/CommandCentre'));
const AgentMarketplace = lazy(() => import('./pages/member/AgentMarketplace'));
const ApiTokens = lazy(() => import('./pages/member/ApiTokens'));
const OAuthAuthorize = lazy(() => import('./pages/OAuthAuthorize'));
const LiveRooms = lazy(() => import('./pages/member/LiveRooms'));
const AssignmentsPage = named(memberPages, 'AssignmentsPage');
const LibraryPage = named(memberPages, 'LibraryPage');
const NotificationsPage = named(memberPages, 'NotificationsPage');
const ProfilePage = named(memberPages, 'ProfilePage');
const ProgramPage = named(memberPages, 'ProgramPage');
const QuestionsPage = named(memberPages, 'QuestionsPage');
const ResourcesPage = named(memberPages, 'ResourcesPage');
const UpgradePage = named(memberPages, 'UpgradePage');

// Warm the most likely next pages in the background once the browser is idle.
if (typeof window !== 'undefined') {
  const warm = () => { authPages(); import('./pages/member/MemberLayout'); };
  (window.requestIdleCallback || ((fn) => setTimeout(fn, 2500)))(warm);
}

// The admin area is loaded only when a Super Admin opens it.
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const people = () => import('./pages/admin/AdminPeople');
const training = () => import('./pages/admin/AdminTraining');
const website = () => import('./pages/admin/AdminWebsite');
const system = () => import('./pages/admin/AdminSystem');
const campaigns = () => import('./pages/admin/AdminCampaigns');
const contentVideos = () => import('./pages/admin/AdminVideos');
const AdminAnnouncements = lazy(() => import('./pages/admin/AdminAnnouncements'));
const AdminLive = lazy(() => import('./pages/admin/AdminLive'));
const AdminMessages = lazy(() => import('./pages/admin/AdminMessages'));
const AdminFeatureCards = lazy(() => import('./pages/admin/AdminFeatureCards'));
const AdminGhostAi = lazy(() => import('./pages/admin/AdminGhostAi'));
const pick = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const AdminModels=lazy(()=>import('./pages/admin/AdminModels'));
const AdminBrainManagement=lazy(()=>import('./pages/admin/AdminBrainManagement'));
const AdminMcpManagement=lazy(()=>import('./pages/admin/AdminMcpManagement'));
const AdminPlugins=lazy(()=>import('./pages/admin/AdminPlugins'));
const AdminFinance=lazy(()=>import('./pages/admin/AdminFinance'));
const AdminCredits=lazy(()=>import('./pages/admin/AdminCredits'));
const Automation=named(()=>import('./pages/Platform'),'Automation');
const Affiliates=named(()=>import('./pages/Platform'),'Affiliates');
const Infrastructure=named(()=>import('./pages/admin/PlatformKit'),'Infrastructure');
const A = {
  Overview: pick(people, 'Overview'), Members: pick(people, 'Members'), Payments: pick(people, 'Payments'), Memberships: pick(people, 'Memberships'),
  Programs: pick(training, 'Programs'), ProgramEditor: pick(training, 'ProgramEditor'), Videos: pick(training, 'Videos'),
  Recordings: pick(training, 'Recordings'), Resources: pick(training, 'Resources'), Assignments: pick(training, 'Assignments'), Questions: pick(training, 'Questions'),
  Content: pick(website, 'Content'), MediaLibrary: pick(website, 'MediaLibrary'), Community: pick(website, 'Community'),
  Notifications: pick(system, 'Notifications'), EmailLogs: pick(system, 'EmailLogs'), Features: pick(system, 'Features'),
  Integrations: pick(system, 'Integrations'), AuditLogs: pick(system, 'AuditLogs'),
  CampaignOverview: pick(campaigns, 'CampaignOverview'), CampaignComposer: pick(campaigns, 'CampaignComposer'),
  CampaignAudience: pick(campaigns, 'CampaignAudience'), CampaignHistory: pick(campaigns, 'CampaignHistory'),
  CampaignDetail: pick(campaigns, 'CampaignDetail'), CampaignReports: pick(campaigns, 'CampaignReports'),
  ContentVideos: pick(contentVideos, 'ContentVideos'), VideoEditor: pick(contentVideos, 'VideoEditor'),
  ContentSeries: pick(contentVideos, 'ContentSeries'), VideoAnalytics: pick(contentVideos, 'VideoAnalytics'),
};

/** Requires login. Members who have not finished onboarding are sent to their current step. */
function RequireMember({ children, allowDuringOnboarding = false }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.role === 'super_admin') return children;
  if(user.role==='main_admin')return <Navigate to='/operations' replace/>;
  if(location.pathname==='/dashboard/agents'||location.pathname.startsWith('/dashboard/ai/'))return children;
  if (!allowDuringOnboarding && user.onboardingStep !== 'complete' &&
      !['/dashboard','/dashboard/profile','/dashboard/notifications'].includes(location.pathname))
    return <Navigate to={coursePathFor(user)} replace />;
  return children;
}

function RequireOperations(){
 const {user,loading}=useAuth();
 if(loading)return <PageLoader/>;
 return user?.role==='main_admin'?<Operations/>:<Navigate to={homePathFor(user)} replace/>;
}
function RequireAdmin({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  // Visual guard only: every admin API call is also checked by the server.
  if (user.role !== 'super_admin') return <Navigate to={homePathFor(user)} replace />;
  return children;
}

function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-6xl font-extrabold text-gold-400">404</p>
      <p className="text-slate-600">This page does not exist.</p>
      <Link to="/" className="btn btn-green">Go home</Link>
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <SplashGate />
      {pushAvailable && <Suspense fallback={null}><PushPrompt /></Suspense>}
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/admin-invitation" element={<Invitation/>}/>
        <Route path="/operations" element={<RequireOperations/>}/>
        <Route path="/login" element={<Login />} />
        <Route path="/unsubscribe" element={<Unsubscribe />} />
        <Route path="/register" element={<Register />} />
        <Route path="/oauth/authorize" element={<OAuthAuthorize />} />

        <Route path="/welcome" element={<RequireMember allowDuringOnboarding><Welcome /></RequireMember>} />
        <Route path="/membership" element={<RequireMember allowDuringOnboarding><Membership /></RequireMember>} />
        <Route path="/program-intro" element={<RequireMember allowDuringOnboarding><ProgramIntro /></RequireMember>} />
        <Route path="/vip-welcome" element={<RequireMember allowDuringOnboarding><VipWelcome /></RequireMember>} />
        <Route path="/payment/callback" element={<RequireMember allowDuringOnboarding><PaymentCallback /></RequireMember>} />

        <Route path="/dashboard" element={<RequireMember><MemberLayout /></RequireMember>}>
          <Route index element={<Navigate to="/dashboard/ai/workspace" replace />} />
          <Route path="live" element={<LiveRooms />} />
          <Route path="program" element={<ProgramPage />} />
          <Route path="library" element={<LibraryPage />} />
          <Route path="lessons" element={<VideoLessons />} />
          <Route path="features" element={<FeatureCatalogue title="All features" />} />
          <Route path="ai/automation" element={<Automation/>}/>
          <Route path="ai/affiliates" element={<Affiliates/>}/>
          <Route path="ai/:section" element={<CommandCentre/>}/>
          <Route path="agents" element={<AgentMarketplace />} />
          <Route path="api-tokens" element={<ApiTokens />} />
          <Route path="resources" element={<ResourcesPage />} />
          <Route path="assignments" element={<AssignmentsPage />} />
          <Route path="questions" element={<QuestionsPage />} />
          <Route path="announcements" element={<AnnouncementsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="upgrade" element={<UpgradePage />} />
          <Route path="profile" element={<ProfilePage />} />
        </Route>

        <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<A.Overview />} />
          <Route path="models" element={<AdminModels/>}/>
          <Route path="brains" element={<AdminBrainManagement/>}/>
          <Route path="mcp" element={<AdminMcpManagement/>}/>
          <Route path="plugins" element={<AdminPlugins/>}/>
          <Route path="finance" element={<AdminFinance/>}/>
          <Route path="credits" element={<AdminCredits/>}/>
          <Route path="automation" element={<Automation admin/>}/>
          <Route path="affiliates" element={<Affiliates admin/>}/>
          <Route path="infrastructure" element={<Infrastructure/>}/>
          <Route path="members" element={<A.Members />} />
          <Route path="payments" element={<A.Payments />} />
          <Route path="memberships" element={<A.Memberships />} />
          <Route path="programs" element={<A.Programs />} />
          <Route path="programs/:id" element={<A.ProgramEditor />} />
          <Route path="videos" element={<A.Videos />} />
          <Route path="recordings" element={<A.Recordings />} />
          <Route path="resources" element={<A.Resources />} />
          <Route path="assignments" element={<A.Assignments />} />
          <Route path="questions" element={<A.Questions />} />
          <Route path="content" element={<A.Content />} />
          <Route path="media" element={<A.MediaLibrary />} />
          <Route path="community" element={<A.Community />} />
          <Route path="team" element={<Team/>}/>
          <Route path="studio" element={<AdminStudio/>}/>
          <Route path="youtube-live" element={<YoutubeScheduler/>}/>
          <Route path="live" element={<AdminLive />} />
          <Route path="messages" element={<AdminMessages />} />
          <Route path="announcements" element={<AdminAnnouncements />} />
          <Route path="notifications" element={<A.Notifications />} />
          <Route path="email-logs" element={<A.EmailLogs />} />
          <Route path="campaigns" element={<A.CampaignOverview />} />
          <Route path="campaigns/new" element={<A.CampaignComposer key="new" />} />
          <Route path="campaigns/audience" element={<A.CampaignAudience />} />
          <Route path="campaigns/history" element={<A.CampaignHistory />} />
          <Route path="campaigns/reports" element={<A.CampaignReports />} />
          <Route path="campaigns/:id" element={<A.CampaignDetail />} />
          <Route path="campaigns/:id/edit" element={<A.CampaignComposer key="edit" />} />
          <Route path="feature-cards" element={<AdminFeatureCards />} />
          <Route path="ghost-ai" element={<AdminGhostAi />} />
          <Route path="ghost-ai/folders" element={<Navigate to="/admin/ghost-ai?view=folders" replace />} />
          <Route path="content-videos" element={<A.ContentVideos />} />
          <Route path="content-videos/new" element={<A.VideoEditor key="new" />} />
          <Route path="content-videos/series" element={<A.ContentSeries />} />
          <Route path="content-videos/analytics" element={<A.VideoAnalytics />} />
          <Route path="content-videos/:id" element={<A.VideoEditor key="edit" />} />
          <Route path="features" element={<A.Features />} />
          <Route path="integrations" element={<A.Integrations />} />
          <Route path="audit" element={<A.AuditLogs />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
