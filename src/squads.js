// Отряды, тревога и проверка гибели группы.
import { S, findUnit } from './state.js';
import { rnd } from './utils.js';
import { t } from './i18n.js';
import { pushLog, showToast } from './fx.js';

export const SQUAD_BREAK_THRESHOLD = 50;
export const SQUAD_BREAK_DURATION = 24;

export function isSquadBroken(squadId) {
  const squad = S.squads[squadId];
  return !!squad && squad.brokenUntil > S.simTime;
}

export function breakSquadMorale(squadId) {
  const squad = S.squads[squadId];
  if (!squad || squad.brokenUntil > S.simTime) return false;
  const survivors = getSquadMembers(squad).filter(function activeMember(member) { return member.state === 'active'; });
  if (!survivors.length) return false;
  squad.brokenUntil = S.simTime + SQUAD_BREAK_DURATION;
  squad.alertUntil = 0;
  squad.parleyUntil = 0;
  squad.talkState = null;
  squad.envoyId = null;
  squad.challengeUntil = 0;
  squad.targetId = null;
  survivors.forEach(function panicMember(member) {
    if (!member.ai) return;
    member.ai.targetId = null;
    member.ai.wait = 0;
    member.ai.think = 0.6;
    member.attackId = null;
  });
  pushLog('log.squadBroken', { squad: t('squads.' + squadId) }, 'good');
  showToast('toast.squadBroken', { squad: t('squads.' + squadId) }, 'good');
  return true;
}

export function handleBanditCasualty(unit) {
  const squad = S.squads[unit.squadId];
  if (!squad) return;
  if (squad.morale === undefined) squad.morale = 100;
  const loss = unit.role === 'leader' ? 60 : unit.role === 'brute' ? 24 : 20;
  squad.morale = Math.max(0, squad.morale - loss);
  if (unit.role === 'leader' || squad.morale <= SQUAD_BREAK_THRESHOLD) breakSquadMorale(squad.id);
}

export function getSquadMembers(squad) {
  const list = [];
  squad.memberIds.forEach(function addMember(id) {
    const unit = findUnit(id);
    if (unit) list.push(unit);
  });
  return list;
}

export function getSquadLabel(unit) {
  const squad = S.squads[unit.squadId];
  return squad ? t('squads.' + unit.squadId) : t('status.squad');
}

export function alertSquad(squadId, target, source) {
  const squad = S.squads[squadId];
  if (!squad || !target) return;
  if (squad.brokenUntil > S.simTime) return;
  const already = squad.alertUntil > S.simTime;
  squad.parleyUntil = 0;
  squad.talkState = null;
  squad.envoyId = null;
  squad.challengeUntil = 0;
  squad.challengeCooldownUntil = Math.max(squad.challengeCooldownUntil || 0, S.simTime + 30);
  squad.alertUntil = Math.max(squad.alertUntil, S.simTime + 18);
  squad.targetId = target.id;
  squad.lastAlertX = target.x;
  squad.lastAlertY = target.y;
  if (!already) {
    getSquadMembers(squad).forEach(function alertMember(member) {
      if (member.state === 'active' && member.ai) {
        member.ai.targetId = target.id;
        member.ai.think = rnd(0, 0.18);
        member.ai.wait = 0;
        if (!member.order) member.attackId = target.id;
      }
    });
    if (squadId === 'dust_dogs' && target.faction === 'player') showToast('toast.spotted', null, 'danger');
    if (source) pushLog('log.squadAlert', { squad: t('squads.' + squadId) }, 'danger');
  }
}

export function checkSquadCollapse() {
  const standing = S.units.some(function stillAlive(unit) {
    return unit.faction === 'player' && (unit.state === 'active' || unit.state === 'coma');
  });
  if (!standing && !S.gameEnded) {
    S.gameEnded = true;
    S.paused = true;
    S.selection.length = 0;
    return;
  }
  const enemiesAlive = S.units.some(function enemyAlive(unit) {
    return unit.faction === 'bandits' && unit.state === 'active';
  });
  if (!enemiesAlive && !S.worldClearedAnnounced && standing) {
    S.worldClearedAnnounced = true;
    showToast('toast.worldQuiet', null, 'good');
    pushLog('log.worldQuiet', null, 'good');
  }
}

