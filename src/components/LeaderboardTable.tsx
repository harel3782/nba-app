import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { NBA_TEAMS, type Team } from '../lib/teams';
import { ShareLeaderboardButton } from './ShareLeaderboardButton';
import { countExactPicks, rankEntries } from '../lib/ranking';

interface Props {
	leagueId: string;
	leagueName: string;
	currentUserId: string;
	refreshTrigger?: number;
	currentUserName?: string;
}

interface LeaderboardEntry {
	user_id: string;
	username: string;
	total_score: number;
	west_score: number;
	east_score: number;
	exact_picks: number;
	rank: number;
}

interface Standing {
	team_id: string;
	actual_rank: number;
	previous_rank: number;
	wins: number;
	losses: number;
}

export function LeaderboardTable({ leagueId, leagueName, currentUserId, refreshTrigger, currentUserName }: Props) {
	const [loading, setLoading] = useState(true);
	const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
	const [standings, setStandings] = useState<Record<string, Standing>>({});
	const [predictionsMap, setPredictionsMap] = useState<Record<string, Record<string, number>>>({});
	const [loadError, setLoadError] = useState(false);
	const [openUserId, setOpenUserId] = useState<string | null>(currentUserId);
	const [openConf, setOpenConf] = useState<'West' | 'East'>('West');
	const [mobileView, setMobileView] = useState<'ranking' | 'h2h'>('ranking');
	const [rivalId, setRivalId] = useState<string | null>(null);
	const [differOnly, setDifferOnly] = useState(true);

	useEffect(() => {
		if (leagueId) {
			fetchFullLeaderboardData();
		}
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [leagueId, refreshTrigger]);

	async function fetchFullLeaderboardData() {
		// Only show the global spinner on the very first load
		if (leaderboard.length === 0) {
			setLoading(true);
		}

		const { data: lbData, error: lbError } = await supabase
			.from('leaderboard')
			.select('user_id, username, total_score, west_score, east_score')
			.eq('league_id', leagueId)
			.order('total_score', { ascending: false });

		const { data: actualData, error: actualError } = await supabase
			.from('official_regular_standings')
			.select('team_id, actual_rank, previous_rank, wins, losses');

		const { data: predsData, error: predsError } = await supabase
			.from('user_regular_picks')
			.select('user_id, team_id, predicted_rank')
			.eq('league_id', leagueId);

		if (lbError || actualError || predsError) {
			console.error('Error loading leaderboard:', lbError ?? actualError ?? predsError);
			setLoadError(true);
			setLoading(false);
			return;
		}
		setLoadError(false);

		const sMap: Record<string, Standing> = {};
		actualData?.forEach(s => sMap[s.team_id] = s);

		const pMap: Record<string, Record<string, number>> = {};
		predsData?.forEach(p => {
			if (!pMap[p.team_id]) pMap[p.team_id] = {};
			pMap[p.team_id][p.user_id] = p.predicted_rank;
		});

		const exact = countExactPicks(predsData ?? [], Object.fromEntries(Object.values(sMap).map(s => [s.team_id, s.actual_rank])));
		const ranked = rankEntries(
			(lbData ?? []).map(u => ({ ...u, exact_picks: exact[u.user_id] ?? 0 })),
			(a, b) => b.total_score - a.total_score || b.exact_picks - a.exact_picks
		);

		setLeaderboard(ranked);
		setStandings(sMap);
		setPredictionsMap(pMap);
		setLoading(false);
	}

	const renderTrend = (teamId: string) => {
		const s = standings[teamId];
		if (!s || !s.previous_rank || s.previous_rank === s.actual_rank) {
			return <span className="text-gray-600 text-[10px] w-4 text-center">●</span>;
		}
		return s.previous_rank > s.actual_rank ? (
			<span className="text-green-500 text-[10px] w-4 text-center font-black animate-pulse">▲</span>
		) : (
			<span className="text-red-500 text-[10px] w-4 text-center font-black">▼</span>
		);
	};

	const renderPredictionBadge = (predictedRank?: number, actualRank?: number) => {
		if (!predictedRank) return <span className="text-gray-400 text-xs font-bold">-</span>;
		if (actualRank === undefined) return <div className="text-gray-300 text-xs font-bold text-center bg-white/5 rounded py-1 w-8 mx-auto">{predictedRank}</div>;

		const diff = predictedRank - actualRank;
		const absDiff = Math.abs(diff);

		let colorClass = 'bg-red-500/10 text-red-400 border-red-500/20';
		if (absDiff === 0) colorClass = 'bg-green-500/20 text-green-400 border-green-500/40 shadow-[0_0_10px_rgba(74,222,128,0.2)]';
		else if (absDiff === 1) colorClass = 'bg-lime-500/20 text-lime-400 border-lime-500/40';
		else if (absDiff === 2) colorClass = 'bg-yellow-500/20 text-yellow-400 border-yellow-500/40';
		else if (absDiff === 3) colorClass = 'bg-orange-500/20 text-orange-400 border-orange-500/40';

		const arrow = diff > 0 ? '▲' : diff < 0 ? '▼' : '✔';

		return (
			<div className={`flex items-center justify-between px-2 py-1 rounded-md border font-black text-xs w-14 lg:w-[3.8rem] mx-auto transition-all ${colorClass}`}>
				<span className="text-white text-xs">{predictedRank}</span>
				<div className="flex items-center gap-0.5">
					<span className="text-[10px]">{arrow}</span>
					{absDiff !== 0 && <span className="text-[10px]">{absDiff}</span>}
				</div>
			</div>
		);
	};

	// Phone layout: one row per player; tapping a row opens that player's picks against the actual standings.
	const renderMobilePlayers = (westTeams: Team[], eastTeams: Team[], leaderScore: number) => (
		<ul className="space-y-2">
			{leaderboard.map((user) => {
				const isMe = user.user_id === currentUserId;
				const isOpen = openUserId === user.user_id;
				const diff = user.total_score - leaderScore;
				const tiedOnTotal = leaderboard.some(o => o.user_id !== user.user_id && o.total_score === user.total_score);
				const teams = openConf === 'West' ? westTeams : eastTeams;
				const status = diff !== 0 ? `${-diff} pts behind` : user.rank === 1 ? 'Leader' : 'Tied on points';
				return (
					<li key={user.user_id} className={`rounded-xl border ${isMe ? 'bg-orange-500/15 border-orange-500/30' : 'bg-white/5 border-white/10'}`}>
						<button
							type="button"
							onClick={() => setOpenUserId(isOpen ? null : user.user_id)}
							aria-expanded={isOpen}
							className="w-full min-h-14 flex items-center gap-3 px-3 py-2 text-left rounded-xl active:bg-white/10 transition-colors"
						>
							<span className="w-6 shrink-0 text-sm font-black text-gray-400">{user.rank}.</span>
							<span className="flex-1 min-w-0">
								<span className="flex items-center gap-1.5 min-w-0">
									<span className={`font-bold truncate ${isMe ? 'text-orange-200' : 'text-gray-100'}`}>
										{isMe && currentUserName ? currentUserName : user.username}
									</span>
									{tiedOnTotal && (
										<span className="shrink-0 text-[11px] font-black text-yellow-400/90 bg-yellow-500/10 border border-yellow-500/20 rounded px-1">
											🎯{user.exact_picks}
										</span>
									)}
								</span>
								<span className="block text-[11px] text-gray-400">{status}</span>
							</span>
							<span className="text-xl font-black text-green-400">{user.total_score || 0}</span>
							<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`w-5 h-5 shrink-0 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}>
								<path d="m6 9 6 6 6-6" />
							</svg>
						</button>
						{isOpen && (
							<div className="px-3 pb-3">
								<div className="mb-3">
									{conferenceSwitch((c) => `${c} · ${(c === 'West' ? user.west_score : user.east_score) || 0} pts`)}
								</div>
								<div className="flex justify-between text-[11px] text-gray-400 mb-1 px-1">
									<span>Actual standings</span>
									<span>🎯 {user.exact_picks} exact · Pick</span>
								</div>
								{!isMe && leaderboard.some(u => u.user_id === currentUserId) && (
									<button
										type="button"
										onClick={() => { setRivalId(user.user_id); setMobileView('h2h'); }}
										className="w-full min-h-11 mb-2 rounded-lg border border-orange-500/30 bg-orange-500/10 text-xs font-black uppercase tracking-wider text-orange-300 active:bg-orange-500/20"
									>
										Compare with you
									</button>
								)}
								<ol className="divide-y divide-white/5">
									{teams.map((team) => {
										const s = standings[team.id];
										return (
											<li key={team.id} className="flex items-center gap-2 py-1.5 px-1">
												<span className="w-5 shrink-0 text-right text-xs font-black text-gray-400">{s?.actual_rank ?? '-'}</span>
												{renderTrend(team.id)}
												<img src={team.logo} alt="" className="w-6 h-6 shrink-0 object-contain" />
												<span className="flex-1 min-w-0 text-sm font-bold text-gray-200">
													{team.id}
													{s && <span className="ml-1.5 text-[11px] font-normal text-gray-400">{s.wins}-{s.losses}</span>}
												</span>
												{renderPredictionBadge(predictionsMap[team.id]?.[user.user_id], s?.actual_rank)}
											</li>
										);
									})}
								</ol>
							</div>
						)}
					</li>
				);
			})}
		</ul>
	);

	const conferenceSwitch = (label: (c: 'West' | 'East') => string) => (
		<div className="flex gap-2">
			{(['West', 'East'] as const).map((c) => (
				<button
					key={c}
					type="button"
					onClick={() => setOpenConf(c)}
					className={`flex-1 min-h-11 rounded-lg text-xs font-black uppercase tracking-wider transition-colors ${openConf === c ? 'bg-[#1D428A] text-white' : 'bg-white/5 text-gray-300'}`}
				>
					{label(c)}
				</button>
			))}
		</div>
	);

	// Phone layout: you against one rival, defaulting to the player just above you (or second place if you lead).
	const renderHeadToHead = (westTeams: Team[], eastTeams: Team[]) => {
		const me = leaderboard.find(u => u.user_id === currentUserId);
		const others = leaderboard.filter(u => u.user_id !== currentUserId);
		if (!me || others.length === 0) {
			return <p className="text-center py-6 text-xs text-gray-400">Head-to-head needs at least one other player in this league.</p>;
		}

		const myIndex = leaderboard.indexOf(me);
		const rival = others.find(u => u.user_id === rivalId) ?? (myIndex > 0 ? leaderboard[myIndex - 1] : others[0]);
		const myName = currentUserName || me.username;
		const teams = openConf === 'West' ? westTeams : eastTeams;
		const differs = (t: Team) => predictionsMap[t.id]?.[me.user_id] !== predictionsMap[t.id]?.[rival.user_id];
		const differCount = teams.filter(differs).length;
		const shown = differOnly ? teams.filter(differs) : teams;
		const gap = me.total_score - rival.total_score;

		return (
			<div className="space-y-3">
				<div className="flex gap-2 overflow-x-auto pb-1">
					{others.map((u) => (
						<button
							key={u.user_id}
							type="button"
							onClick={() => setRivalId(u.user_id)}
							className={`shrink-0 min-h-11 px-4 rounded-full border text-sm font-bold whitespace-nowrap transition-colors ${u.user_id === rival.user_id ? 'bg-orange-600 border-orange-500 text-white' : 'bg-white/5 border-white/10 text-gray-300'}`}
						>
							{u.rank}. {u.username}
						</button>
					))}
				</div>

				<div className="grid grid-cols-2 gap-2">
					{[{ u: me, name: myName, mine: true }, { u: rival, name: rival.username, mine: false }].map(({ u, name, mine }) => (
						<div key={u.user_id} className={`rounded-xl p-3 text-center border ${mine ? 'bg-orange-500/15 border-orange-500/30' : 'bg-white/5 border-white/10'}`}>
							<div className={`text-xs font-bold truncate ${mine ? 'text-orange-200' : 'text-gray-300'}`}>{name}</div>
							<div className="text-2xl font-black text-green-400">{u.total_score || 0}</div>
							<div className="text-[11px] text-gray-400">W {u.west_score || 0} · E {u.east_score || 0} · 🎯{u.exact_picks}</div>
						</div>
					))}
				</div>
				<p className="text-center text-xs font-bold text-gray-300">
					{gap > 0 ? `You lead by ${gap}` : gap < 0 ? `${rival.username} leads by ${-gap}` : 'Level on points'}
				</p>

				{conferenceSwitch((c) => c)}
				<div className="flex gap-2">
					<button
						type="button"
						onClick={() => setDifferOnly(true)}
						className={`flex-1 min-h-11 rounded-lg text-xs font-bold transition-colors ${differOnly ? 'bg-white/15 text-white' : 'bg-white/5 text-gray-300'}`}
					>
						Different picks ({differCount})
					</button>
					<button
						type="button"
						onClick={() => setDifferOnly(false)}
						className={`flex-1 min-h-11 rounded-lg text-xs font-bold transition-colors ${!differOnly ? 'bg-white/15 text-white' : 'bg-white/5 text-gray-300'}`}
					>
						All {teams.length}
					</button>
				</div>

				<div className="grid grid-cols-[3.5rem_1fr_3.5rem] gap-2 text-[11px] text-gray-400 px-1">
					<span className="text-center truncate">You</span>
					<span className="text-center">Team (actual)</span>
					<span className="text-center truncate">{rival.username}</span>
				</div>
				{shown.length === 0 ? (
					<p className="text-center py-4 text-xs text-gray-400">You picked the same spot for every {openConf} team.</p>
				) : (
					<ol className="divide-y divide-white/5">
						{shown.map((team) => {
							const s = standings[team.id];
							return (
								<li key={team.id} className="grid grid-cols-[3.5rem_1fr_3.5rem] items-center gap-2 py-1.5 px-1">
									{renderPredictionBadge(predictionsMap[team.id]?.[me.user_id], s?.actual_rank)}
									<span className="flex items-center justify-center gap-1.5 min-w-0">
										<img src={team.logo} alt="" className="w-6 h-6 shrink-0 object-contain" />
										<span className="text-sm font-bold text-gray-200">{team.id}</span>
										<span className="text-[11px] text-gray-400">({s?.actual_rank ?? '-'})</span>
									</span>
									{renderPredictionBadge(predictionsMap[team.id]?.[rival.user_id], s?.actual_rank)}
								</li>
							);
						})}
					</ol>
				)}
			</div>
		);
	};

	const renderConferenceTable = (title: string, teams: Team[], conf: 'West' | 'East') => {
		const leaderTeam = teams[0];
		const leaderStats = leaderTeam ? standings[leaderTeam.id] : null;

		return (
			<div className="flex-1 min-w-0 bg-black/20 border border-white/10 rounded-2xl overflow-hidden shadow-2xl backdrop-blur-md">
				<div className="bg-[#1D428A]/80 p-4 border-b border-white/10">
					<h3 className="text-lg font-black uppercase italic tracking-widest text-white">{title} Conference</h3>
				</div>
				<div className="hidden sm:block overflow-x-auto scrollbar-hide">
					<table className="w-full text-left border-collapse">
						<thead>
							<tr className="bg-[#0f172a] text-xs uppercase tracking-wider text-gray-400">
								<th className="sticky left-0 bg-[#0f172a] z-20 p-1.5 sm:p-2 lg:p-4 border-b border-white/5 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">Team</th>
								<th className="hidden sm:table-cell p-1.5 sm:p-2 lg:p-3 border-b border-white/10 border-l border-white/5 text-center bg-black/40 w-12">W</th>
								<th className="hidden sm:table-cell p-1.5 sm:p-2 lg:p-3 border-b border-white/10 border-l border-white/5 text-center bg-black/40 w-12">L</th>
								<th className="hidden sm:table-cell p-1.5 sm:p-2 lg:p-3 border-b border-white/10 border-l border-white/5 text-center bg-black/40 w-14 text-orange-400">GB</th>
								{leaderboard.map((user) => (
									<th key={user.user_id} className={`p-1.5 sm:p-2 lg:p-3 border-b border-white/5 text-center min-w-[4.5rem] lg:min-w-[5.5rem] border-l border-white/5 ${user.user_id === currentUserId ? 'bg-orange-900/20 text-orange-300' : ''}`}>
										<div className="flex flex-col items-center">
											<span className="text-white text-[9px] sm:text-[10px] lg:text-[11px] truncate max-w-[3.8rem] sm:max-w-[4.5rem] lg:max-w-[4.8rem]">
												{user.user_id === currentUserId && currentUserName ? currentUserName : user.username}
											</span>
											<span className="text-green-400 text-[8px] sm:text-[9px] lg:text-[10px] font-black">{conf === 'West' ? (user.west_score || 0) : (user.east_score || 0)} PTS</span>
										</div>
									</th>
								))}
							</tr>
						</thead>
						<tbody className="text-sm">
							{teams.map((team, idx) => {
								const s = standings[team.id];
								const actualRank = s?.actual_rank;
								
								let gbDisplay = "-";
								if (leaderStats && s && idx > 0) {
									const gbValue = ((leaderStats.wins - s.wins) + (s.losses - leaderStats.losses)) / 2;
									gbDisplay = gbValue.toString();
								}

								return (
									<tr key={team.id} className="border-b border-white/5 hover:bg-white/5 group">
										<td className="sticky left-0 bg-[#162032] z-10 p-1.5 sm:p-2 lg:p-4 pr-4 sm:pr-4 whitespace-nowrap">
											<div className="flex items-center gap-2 sm:gap-3">
												<span className="text-gray-500 font-black w-4 text-[11px]">{idx + 1}.</span>
												<div className="flex items-center justify-center">
													{renderTrend(team.id)}
												</div>
												<img src={team.logo} alt={team.id} className="w-6 h-6 object-contain" />
												<span className="font-bold text-gray-200 text-xs tracking-wide">{team.id}</span>
											</div>
										</td>
										<td className="hidden sm:table-cell min-w-[2.75rem] p-1.5 sm:p-2 lg:p-3 text-center bg-black/30 border-l border-white/5 font-bold text-white text-xs whitespace-nowrap">{s?.wins ?? '-'}</td>
										<td className="hidden sm:table-cell min-w-[2.75rem] p-1.5 sm:p-2 lg:p-3 text-center bg-black/30 border-l border-white/5 font-bold text-white text-xs whitespace-nowrap">{s?.losses ?? '-'}</td>
										<td className="hidden sm:table-cell min-w-[3rem] p-1.5 sm:p-2 lg:p-3 text-center bg-black/30 border-l border-white/5 font-bold text-white text-xs whitespace-nowrap">{gbDisplay}</td>
										{leaderboard.map((user) => (
											<td key={user.user_id} className={`p-2 text-center border-l border-white/5 ${user.user_id === currentUserId ? 'bg-orange-900/10' : ''}`}>
												{renderPredictionBadge(predictionsMap[team.id]?.[user.user_id], actualRank)}
											</td>
										))}
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
			</div>
		);
	};

	if (loading && leaderboard.length === 0) return <div className="text-center py-24 text-orange-400 animate-pulse font-black tracking-widest italic">LOADING LEADERBOARD...</div>;

	const westTeams = [...NBA_TEAMS.filter(t => t.conference === 'West')].sort((a, b) => (standings[a.id]?.actual_rank ?? 99) - (standings[b.id]?.actual_rank ?? 99));
	const eastTeams = [...NBA_TEAMS.filter(t => t.conference === 'East')].sort((a, b) => (standings[a.id]?.actual_rank ?? 99) - (standings[b.id]?.actual_rank ?? 99));
	const leaderScore = leaderboard[0]?.total_score || 0;

	return (
		<div className="w-full flex flex-col gap-8 items-center max-w-full">
			<div className="w-full max-w-2xl bg-black/40 rounded-3xl border border-white/10 p-3 sm:p-5 shadow-2xl backdrop-blur-xl relative">
				<div className="flex items-center justify-between gap-3 mb-5">
					<h4 className="text-[11px] font-black uppercase tracking-[0.4em] text-orange-400 italic">Overall Scoreboard</h4>
					<div className="flex items-center gap-3">
						{loading && (
							<div className="flex items-center gap-2">
								<div className="w-2 h-2 bg-orange-500 rounded-full animate-ping"></div>
								<span className="text-[10px] font-black text-orange-500 uppercase italic">Updating...</span>
							</div>
						)}
						<ShareLeaderboardButton
							leagueName={leagueName}
							title="Regular Season"
							columns={['West', 'East', 'Total']}
							rows={leaderboard.map(u => ({
								name: u.user_id === currentUserId && currentUserName ? currentUserName : u.username,
								values: [u.west_score || 0, u.east_score || 0, u.total_score || 0],
								isMe: u.user_id === currentUserId,
								rank: u.rank,
							}))}
						/>
					</div>
				</div>
				<div className="hidden sm:grid grid-cols-3 sm:grid-cols-5 gap-2 text-center border-b border-white/10 pb-3 mb-3 text-[10px] sm:text-xs font-black text-gray-500 uppercase tracking-widest">
					<div className="text-left pl-3">Player</div>
					<div className="hidden sm:block">West</div>
					<div className="hidden sm:block">East</div>
					<div className="text-white">Total</div>
					<div className="text-orange-500/80">Diff</div>
				</div>
				<div className="space-y-1.5">
					{leaderboard.length === 0 ? (
						loadError ? (
							<div className="text-center py-6 space-y-3">
								<p className="text-red-300 text-xs uppercase tracking-widest font-bold">Couldn't load the leaderboard.</p>
								<button onClick={fetchFullLeaderboardData} className="min-h-11 px-6 rounded-lg bg-white/10 text-white font-bold active:scale-95 transition-all">Retry</button>
							</div>
						) : (
							<div className="text-center py-6 text-gray-400 text-xs uppercase tracking-widest font-bold">Waiting for predictions...</div>
						)
					) : (
						leaderboard.map((user) => {
							const diff = user.total_score - leaderScore;
							const tiedOnTotal = leaderboard.some(o => o.user_id !== user.user_id && o.total_score === user.total_score);
							return (
								<div key={user.user_id} className={`hidden sm:grid grid-cols-3 sm:grid-cols-5 gap-2 text-center py-2.5 rounded-xl transition-all ${user.user_id === currentUserId ? 'bg-orange-500/15 border border-orange-500/30 shadow-lg' : 'hover:bg-white/5 border border-transparent'}`}>
									<div className="text-left pl-2 sm:pl-3 flex items-center gap-1.5 sm:gap-2.5 min-w-0">
										<span className="text-[11px] font-black text-gray-400 flex-shrink-0">{user.rank}.</span>
										<span className="font-bold text-gray-100 text-xs truncate">
											{user.user_id === currentUserId && currentUserName ? currentUserName : user.username}
										</span>
										{tiedOnTotal && (
											<span title="Exact picks (tiebreaker)" className="flex-shrink-0 text-[11px] font-black text-yellow-400/90 bg-yellow-500/10 border border-yellow-500/20 rounded px-1">
												🎯{user.exact_picks}
											</span>
										)}
									</div>
									<div className="hidden sm:block text-blue-400/90 font-bold text-xs">{user.west_score || 0}</div>
									<div className="hidden sm:block text-blue-400/90 font-bold text-xs">{user.east_score || 0}</div>
									<div className="text-green-400 font-black text-sm">{user.total_score || 0}</div>
									<div className="text-orange-500/80 text-xs font-black">{diff === 0 ? '-' : diff}</div>
								</div>
							);
						})
					)}
				</div>
				{leaderboard.length > 0 && (
					<div className="sm:hidden space-y-3">
						<div className="flex gap-1 p-1 rounded-xl bg-black/40 border border-white/10">
							{([['ranking', 'Rankings'], ['h2h', 'Head-to-head']] as const).map(([v, label]) => (
								<button
									key={v}
									type="button"
									onClick={() => setMobileView(v)}
									className={`flex-1 min-h-11 rounded-lg text-xs font-black uppercase tracking-wider transition-colors ${mobileView === v ? 'bg-orange-600 text-white' : 'text-gray-300'}`}
								>
									{label}
								</button>
							))}
						</div>
						{mobileView === 'ranking' ? renderMobilePlayers(westTeams, eastTeams, leaderScore) : renderHeadToHead(westTeams, eastTeams)}
					</div>
				)}
				{leaderboard.some(u => leaderboard.some(o => o.user_id !== u.user_id && o.total_score === u.total_score)) && (
					<p className="text-xs text-gray-400 mt-3">🎯 = exact picks, used to break ties</p>
				)}
			</div>
			<div className="w-full hidden sm:flex flex-col xl:flex-row gap-8 items-start">
				<div className="flex flex-col xl:flex-row w-full gap-8">
					{renderConferenceTable('Western', westTeams, 'West')}
					{renderConferenceTable('Eastern', eastTeams, 'East')}
				</div>
			</div>
		</div>
	);
}