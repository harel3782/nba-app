import { useEffect, useState } from 'react';
import { supabase } from './lib/supabaseClient';
import { Auth } from './components/Auth';
import { LeagueManager } from './components/LeagueManager';
import { ProfileModal } from './components/ProfileModal';
import { LeagueSettingsModal } from './components/LeagueSettingsModal';
import { Header } from './components/Header';
import { AdminPanel } from './components/AdminPanel';
import { LeagueHeader } from './components/LeagueHeader';
import { MainContent } from './components/MainContent';
import type { Session } from '@supabase/supabase-js';
import type { ScoringConfig } from './lib/scoring';
import { capturePendingJoin, clearPendingJoin } from './lib/invite';
import { JoinLeaguePrompt } from './components/JoinLeaguePrompt';
import { SetNewPasswordModal } from './components/SetNewPasswordModal';

interface LeagueDetails {
	id: string;
	name: string;
	created_by: string;
	regular_season_lock_at: string | null;
	playoff_lock_at: string | null;
	scoring_config: ScoringConfig | null;
}

type Tab = 'standings' | 'leaderboard' | 'bracket';
const TABS: Tab[] = ['standings', 'leaderboard', 'bracket'];

function App() {
	const [session, setSession] = useState<Session | null>(null);
	const [currentLeagueId, setCurrentLeagueId] = useState<string | null>(() => localStorage.getItem('nba_currentLeagueId') || null);
	const [activeTab, setActiveTab] = useState<Tab>(() => {
		const saved = localStorage.getItem('nba_activeTab');
		return TABS.find(t => t === saved) ?? 'standings';
	});
	const [leagueDetails, setLeagueDetails] = useState<LeagueDetails | null>(null);
	const [displayName, setDisplayName] = useState('');
	const [isProfileOpen, setIsProfileOpen] = useState(false);
	const [isSettingsOpen, setIsSettingsOpen] = useState(false);
	const [showAdminPanel, setShowAdminPanel] = useState(false);
	const [loading, setLoading] = useState(false);
	const [refreshTrigger, setRefreshTrigger] = useState(0);
	const [, setLockTick] = useState(0);
	const [pendingJoin, setPendingJoin] = useState<string | null>(() => capturePendingJoin());
	const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

	useEffect(() => {
		const handleFocus = () => setRefreshTrigger(prev => prev + 1);
		window.addEventListener('focus', handleFocus);
		return () => window.removeEventListener('focus', handleFocus);
	}, []);

	useEffect(() => {
		if (currentLeagueId) localStorage.setItem('nba_currentLeagueId', currentLeagueId);
		else localStorage.removeItem('nba_currentLeagueId');
	}, [currentLeagueId]);

	useEffect(() => { localStorage.setItem('nba_activeTab', activeTab); }, [activeTab]);

	useEffect(() => {
		supabase.auth.getSession().then(({ data: { session } }) => {
			setSession(session);
			if (session) updateLocalName(session);
		});
		const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
			if (event === 'PASSWORD_RECOVERY') setIsPasswordRecovery(true);
			setSession(session);
			if (session) updateLocalName(session);
			else {
				setCurrentLeagueId(null);
				setLeagueDetails(null);
				setDisplayName('');
				setShowAdminPanel(false);
				localStorage.removeItem('nba_currentLeagueId');
				localStorage.removeItem('nba_activeTab');
			}
		});
		return () => subscription.unsubscribe();
	}, []);

	const updateLocalName = (session: Session) => {
		const metaName = session.user.user_metadata?.display_name;
		const emailName = session.user.email?.split('@')[0] || 'User';
		setDisplayName(metaName || emailName);
	};

	useEffect(() => {
		if (currentLeagueId) fetchLeagueData(currentLeagueId);
		else setLeagueDetails(null);
	}, [currentLeagueId]);

	async function fetchLeagueData(leagueId: string) {
		setLoading(true);
		try {
			const { data, error } = await supabase.from('leagues').select('*').eq('id', leagueId).single();
			if (error) throw error;
			setLeagueDetails(data);
		} catch (error) {
			console.error(error);
			setCurrentLeagueId(null);
		} finally { setLoading(false); }
	}

	const now = new Date();
	const regularLocked = leagueDetails?.regular_season_lock_at ? now > new Date(leagueDetails.regular_season_lock_at) : false;
	const playoffLocked = leagueDetails?.playoff_lock_at ? now > new Date(leagueDetails.playoff_lock_at) : false;

	if (!session) {
		return (
			<>
				{pendingJoin && (
					<div className="fixed top-0 inset-x-0 z-[100] bg-orange-600 text-white text-center text-sm font-bold px-4 py-2.5 shadow-lg">
						🏀 You've been invited to a league. Log in or sign up to join.
					</div>
				)}
				<Auth />
			</>
		);
	}
	if (loading && !leagueDetails) return <div className="min-h-screen bg-[#0f172a] flex items-center justify-center text-4xl animate-spin">🏀</div>;

	const isSuperAdmin = session.user.email === import.meta.env.VITE_SUPER_ADMIN_EMAIL;

	return (
		<div className="min-h-screen bg-gradient-to-br from-[#1D428A] to-[#002B5C] text-white font-sans selection:bg-orange-400 selection:text-black">
			<ProfileModal 
				isOpen={isProfileOpen} 
				onClose={() => setIsProfileOpen(false)} 
				currentName={displayName} 
				userId={session.user.id} 
				onUpdate={(n) => { 
					setDisplayName(n); 
					if (currentLeagueId) fetchLeagueData(currentLeagueId);
					setRefreshTrigger(p => p + 1);
				}} 
			/>
			
			{leagueDetails && isSettingsOpen && (
				<LeagueSettingsModal 
					isOpen={isSettingsOpen} 
					onClose={() => setIsSettingsOpen(false)} 
					leagueId={leagueDetails.id} 
					currentName={leagueDetails.name} 
					currentRegularLockDate={leagueDetails.regular_season_lock_at} 
					currentPlayoffLockDate={leagueDetails.playoff_lock_at} 
					currentScoringConfig={leagueDetails.scoring_config}
					onUpdate={() => { fetchLeagueData(leagueDetails.id); setRefreshTrigger(p => p + 1); }} 
					onDelete={() => { setCurrentLeagueId(null); setLeagueDetails(null); setIsSettingsOpen(false); }} 
				/>
			)}
			
			{isPasswordRecovery && <SetNewPasswordModal onDone={() => setIsPasswordRecovery(false)} />}

			{pendingJoin && !isPasswordRecovery && (
				<JoinLeaguePrompt
					leagueId={pendingJoin}
					userId={session.user.id}
					onJoined={(id) => {
						setCurrentLeagueId(id);
						setRefreshTrigger(p => p + 1);
					}}
					onClose={() => {
						clearPendingJoin();
						setPendingJoin(null);
					}}
				/>
			)}

			<Header
				displayName={displayName} 
				isSuperAdmin={isSuperAdmin} 
				showAdminPanel={showAdminPanel} 
				setShowAdminPanel={setShowAdminPanel} 
				setIsProfileOpen={setIsProfileOpen} 
				onLogout={() => supabase.auth.signOut()} 
			/>
			
			<main className="w-full max-w-full p-2 sm:p-4 md:p-8 flex flex-col items-center">
				
				{isSuperAdmin && showAdminPanel && <AdminPanel />}
				
				<div className="w-full max-w-4xl mb-6">
					<LeagueManager 
						userId={session.user.id} 
						currentLeagueId={currentLeagueId} 
						onLeagueChange={(id) => setCurrentLeagueId(id)} 
						refreshTrigger={refreshTrigger} 
					/>
				</div>
				
				{currentLeagueId && leagueDetails ? (
					<div className="w-full max-w-full">
						<LeagueHeader 
							leagueDetails={leagueDetails} 
							currentLeagueId={currentLeagueId} 
							currentUserId={session.user.id}
							isLeagueAdmin={session.user.id === leagueDetails.created_by}
							setIsSettingsOpen={setIsSettingsOpen}
							onLeft={() => {
								setCurrentLeagueId(null);
								setLeagueDetails(null);
								setRefreshTrigger(p => p + 1);
							}}
						/>
						
						{/* Bottom bar on phones (thumb reach), inline pill on larger screens. */}
						<nav className="fixed bottom-0 inset-x-0 z-50 flex gap-1 bg-[#0b1630]/95 border-t border-white/10 p-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] shadow-2xl backdrop-blur-xl sm:static sm:w-fit sm:mx-auto sm:mb-10 sm:gap-2 sm:justify-center sm:bg-black/40 sm:border sm:border-white/5 sm:rounded-2xl sm:pb-1.5">
							{TABS.map((t) => (
								<button
									key={t}
									onClick={() => setActiveTab(t)}
									className={`flex-1 sm:flex-none min-h-11 px-3 sm:px-10 py-3.5 rounded-xl text-xs font-black uppercase transition-all active:scale-95 ${activeTab === t ? 'bg-orange-600 text-white shadow-lg' : 'text-gray-300 hover:text-white'}`}
								>
									{t === 'bracket' ? 'Playoffs' : t}
								</button>
							))}
						</nav>

						<MainContent 
							activeTab={activeTab}
							session={session}
							currentLeagueId={currentLeagueId}
							leagueName={leagueDetails.name}
							scoringConfig={leagueDetails.scoring_config}
							regularLocked={regularLocked}
							playoffLocked={playoffLocked}
							regularLockAt={leagueDetails.regular_season_lock_at}
							playoffLockAt={leagueDetails.playoff_lock_at}
							onLockExpire={() => setLockTick(t => t + 1)}
							forceRefresh={() => setRefreshTrigger(p => p + 1)}
							refreshTrigger={refreshTrigger}
							currentUserName={displayName}
						/>
					</div>
				) : (
					<div className="text-center py-20 text-white/50 animate-pulse w-full">
						<h3 className="text-2xl font-bold italic tracking-tighter">👆 SELECT OR CREATE A LEAGUE ABOVE TO START</h3>
					</div>
				)}
			</main>
		</div>
	);
}

export default App;