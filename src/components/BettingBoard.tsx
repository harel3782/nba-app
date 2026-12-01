import { useState, useEffect, useImperativeHandle, type Ref } from 'react';
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';
import { NBA_TEAMS, type Team } from '../lib/teams';
import { supabase } from '../lib/supabaseClient';

export interface BettingBoardHandle {
	save: () => Promise<boolean>;
}

interface Props {
	conference: 'West' | 'East';
	userId: string;
	leagueId: string | null;
	isLocked: boolean;
	ref?: Ref<BettingBoardHandle>;
}

export function BettingBoard({ conference, userId, leagueId, isLocked, ref }: Props) {
	const [teams, setTeams] = useState<Team[]>([]);
	const [initialLoad, setInitialLoad] = useState(true);
	const [loadError, setLoadError] = useState(false);
	const [actualStandings, setActualStandings] = useState<Record<string, number>>({});

	const conferenceTeams = NBA_TEAMS.filter((t) => t.conference === conference);

	useEffect(() => {
		loadUserPredictionsAndStandings();
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [userId, leagueId]);

	useImperativeHandle(ref, () => ({ save: savePredictions }));

	async function loadUserPredictionsAndStandings() {
		if (!userId || !leagueId) return;

		// Only show loading state if we have no teams data yet
		if (teams.length === 0) {
			setInitialLoad(true);
		}

		const { data: predData, error: predError } = await supabase
			.from('user_regular_picks')
			.select('team_id, predicted_rank')
			.eq('user_id', userId)
			.eq('league_id', leagueId)
			.in('team_id', conferenceTeams.map((t) => t.id))
			.order('predicted_rank', { ascending: true });

		// Showing the default order after a failed load would let Save overwrite the real picks.
		if (predError) {
			console.error('Error loading picks:', predError);
			setLoadError(true);
			setInitialLoad(false);
			return;
		}
		setLoadError(false);

		const { data: actualData } = await supabase
			.from('official_regular_standings')
			.select('team_id, actual_rank')
			.in('team_id', conferenceTeams.map((t) => t.id));

		const standingsMap: Record<string, number> = {};
		if (actualData) {
			actualData.forEach(s => { standingsMap[s.team_id] = s.actual_rank; });
		}
		setActualStandings(standingsMap);

		if (predData && predData.length > 0) {
			const orderedTeams = predData
				.map((p) => conferenceTeams.find((t) => t.id === p.team_id))
				.filter((t): t is Team => !!t);
			const missingTeams = conferenceTeams.filter((t) => !orderedTeams.some((ot) => ot.id === t.id));
			setTeams([...orderedTeams, ...missingTeams]);
		} else {
			setTeams(conferenceTeams);
		}
		setInitialLoad(false);
	}

	const handleOnDragEnd = (result: DropResult) => {
		if (isLocked) return;
		if (!result.destination) return;
		const items = Array.from(teams);
		const [reorderedItem] = items.splice(result.source.index, 1);
		items.splice(result.destination.index, 0, reorderedItem);
		setTeams(items);
	};

	const moveTeam = (index: number, delta: -1 | 1) => {
		const target = index + delta;
		if (isLocked || target < 0 || target >= teams.length) return;
		const items = Array.from(teams);
		[items[index], items[target]] = [items[target], items[index]];
		setTeams(items);
	};

	async function savePredictions(): Promise<boolean> {
		if (loadError) {
			alert(`Your ${conference} picks didn't load, so saving now could overwrite them. Tap Retry first.`);
			return false;
		}
		if (isLocked || teams.length === 0) return false;
		const predictionsToUpsert = teams.map((team, index) => ({
			user_id: userId,
			league_id: leagueId,
			team_id: team.id,
			predicted_rank: index + 1,
			conference: conference,
		}));

		const { error } = await supabase.from('user_regular_picks').upsert(predictionsToUpsert, { onConflict: 'user_id, league_id, team_id' });
		if (error) {
			console.error('Error saving:', error);
			alert(`Could not save your ${conference} picks: ${error.message}`);
			return false;
		}
		return true;
	}

	if (loadError) {
		return (
			<div className="w-full p-6 rounded-xl border border-red-500/30 bg-red-900/20 text-center space-y-4">
				<p className="text-red-300 font-bold">Couldn't load your {conference} picks.</p>
				<button onClick={loadUserPredictionsAndStandings} className="min-h-11 px-6 rounded-lg bg-white/10 text-white font-bold active:scale-95 transition-all">
					Retry
				</button>
			</div>
		);
	}

	if (initialLoad && teams.length === 0) return <div className="text-white/50 text-center p-10 font-black italic animate-pulse">LOADING TEAMS...</div>;

	return (
		<div className="w-full p-3 sm:p-6 lg:p-8 rounded-xl border transition-all bg-black/20 border-white/10 shadow-lg relative">
			{initialLoad && teams.length > 0 && (
				<div className="absolute top-4 right-6">
					<div className="w-2 h-2 bg-blue-500 rounded-full animate-ping"></div>
				</div>
			)}
			<h2 className="text-2xl font-bold mb-6 text-white border-b border-white/10 pb-3 flex justify-between items-center">
				<span className="uppercase tracking-wider">{conference}</span>
				{isLocked ? (
					<span className="text-xs font-bold text-red-400 bg-red-900/30 px-3 py-1.5 rounded border border-red-500/30">🔒 LOCKED</span>
				) : (
					<span className="text-xs font-normal text-blue-200 mt-1 bg-blue-900/20 px-3 py-1 rounded-full border border-blue-500/20">Drag ☰ or use arrows</span>
				)}
			</h2>

			<DragDropContext onDragEnd={handleOnDragEnd}>
				<Droppable droppableId={conference}>
					{(provided) => (
						<ul className="space-y-2.5" {...provided.droppableProps} ref={provided.innerRef}>
							{teams.map((team, index) => {
								const predictedRank = index + 1;
								const actualRank = actualStandings[team.id];
								let diffIndicator = null;

								if (actualRank !== undefined) {
									const diff = predictedRank - actualRank;
									const absDiff = Math.abs(diff);
									let colorClass = 'bg-red-500/10 text-red-400 border-red-500/20';
									if (absDiff === 0) colorClass = 'bg-green-500/20 text-green-400 border-green-500/40 shadow-[0_0_10px_rgba(74,222,128,0.2)]';
									else if (absDiff === 1) colorClass = 'bg-lime-500/20 text-lime-400 border-lime-500/40';
									else if (absDiff === 2) colorClass = 'bg-yellow-500/20 text-yellow-400 border-yellow-500/40';
									else if (absDiff === 3) colorClass = 'bg-orange-500/20 text-orange-400 border-orange-500/40';

									const arrow = diff > 0 ? '▲' : diff < 0 ? '▼' : '✔';
									diffIndicator = (
										<div className={`flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-md border font-black text-[12px] min-w-[3rem] sm:min-w-[3.5rem] transition-all ${colorClass}`}>
											<span>{arrow}</span>
											{absDiff !== 0 && <span>{absDiff}</span>}
										</div>
									);
								}

								return (
									<Draggable key={team.id} draggableId={team.id} index={index} isDragDisabled={isLocked}>
										{(provided, snapshot) => (
											<li ref={provided.innerRef} {...provided.draggableProps}
												className={`relative p-2 sm:p-3 md:p-4 rounded-lg flex items-center justify-between gap-2 transition-all border ${snapshot.isDragging ? 'bg-[#1D428A] shadow-2xl scale-105 z-50 ring-2 ring-orange-500 border-orange-400' : 'bg-gray-800 border-gray-700'}`}>
												<div className="flex items-center gap-2 sm:gap-4 md:gap-5 min-w-0">
													<span className={`font-black w-6 shrink-0 text-right text-lg md:text-xl ${predictedRank <= 6 ? 'text-green-400' : predictedRank <= 10 ? 'text-orange-400' : 'text-gray-400'}`}>
														{predictedRank}.
													</span>
													<img src={team.logo} alt={team.name} className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 shrink-0 object-contain drop-shadow-md" draggable={false} />
													<div className="flex flex-col min-w-0">
														<span className="font-bold text-gray-200 text-sm md:text-base tracking-wide leading-tight break-words">{team.name}</span>
														<span className="text-xs uppercase tracking-wider text-gray-400 font-medium">{team.id}</span>
													</div>
												</div>
												<div className="flex items-center gap-1 sm:gap-3 md:gap-4 shrink-0">
													{diffIndicator}
													{!isLocked && (
														<>
															<button type="button" onClick={() => moveTeam(index, -1)} disabled={index === 0} aria-label={`Move ${team.name} up`} className="w-10 h-11 flex items-center justify-center rounded-md bg-white/5 text-gray-300 active:bg-white/20 disabled:opacity-30">▲</button>
															<button type="button" onClick={() => moveTeam(index, 1)} disabled={index === teams.length - 1} aria-label={`Move ${team.name} down`} className="w-10 h-11 flex items-center justify-center rounded-md bg-white/5 text-gray-300 active:bg-white/20 disabled:opacity-30">▼</button>
															<div {...provided.dragHandleProps} aria-label={`Drag ${team.name}`} className="w-10 h-11 flex items-center justify-center text-gray-400 hover:text-white transition-colors cursor-grab touch-none">☰</div>
														</>
													)}
												</div>
											</li>
										)}
									</Draggable>
								);
							})}
							{provided.placeholder}
						</ul>
					)}
				</Droppable>
			</DragDropContext>
		</div>
	);
}