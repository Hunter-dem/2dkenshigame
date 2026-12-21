// Мирные переговоры с бандами: оклик, требование дани, угроза и временное перемирие.
import { S, findUnit, getWeapon } from './state.js';
import { clamp, distance, rnd } from './utils.js';
import { t } from './i18n.js';
import { pushLog, showToast } from './fx.js';
import { alertSquad, getSquadMembers } from './squads.js';
import { getHero, getLevelInfo, grantXP } from './progression.js';

export const DIALOGUE_RANGE = 340;
export const CHALLENGE_DURATION = 13;
export const TALK_DISTANCE = 58;
export const SOLO_FALL_RECOVERY = 12;

function activeSquadMembers(squad) {
  return squad ? getSquadMembers(squad).filter(function activeMember(member) { return member.state === 'active'; }) : [];
}

export function isParleyActive(squad) {
  return !!squad && squad.parleyUntil > S.simTime;
}

export function isChallengeActive(squad) {
  return !!squad && squad.talkState === 'approach' && squad.challengeUntil > S.simTime && squad.alertUntil <= S.simTime;
}

export function canTalkToBandit(unit) {
  if (!unit || unit.faction !== 'bandits' || unit.state !== 'active') return false;
  const hero = getHero(), squad = S.squads[unit.squadId];
  if (!hero || hero.state !== 'active' || !squad || squad.brokenUntil > S.simTime || squad.alertUntil > S.simTime) return false;
  return distance(unit.x, unit.y, hero.x, hero.y) <= DIALOGUE_RANGE;
}

export function findTalkTarget() {
  const hero = getHero();
  if (!hero || hero.state !== 'active') return null;
  let best = null, bestDist = DIALOGUE_RANGE;
  S.units.forEach(function candidate(unit) {
    if (!canTalkToBandit(unit)) return;
    const dist = distance(unit.x, unit.y, hero.x, hero.y);
    if (dist < bestDist) { best = unit; bestDist = dist; }
  });
  return best;
}

export function beginBanditChallenge(squad, target) {
  if (!squad || !target || squad.alertUntil > S.simTime || squad.brokenUntil > S.simTime) return false;
  // Пока банда уже идёт на разговор или пережидает паузу, повторный оклик не создаётся.
  if (S.dialogue || isParleyActive(squad) || squad.talkState || squad.challengeUntil > S.simTime || (squad.challengeCooldownUntil || 0) > S.simTime) return false;
  const members = activeSquadMembers(squad);
  if (!members.length) return false;
  let envoy = members.find(function leaderFirst(member) { return member.role === 'leader'; }) || null;
  if (!envoy) {
    envoy = members.reduce(function closest(best, member) {
      return !best || distance(member.x, member.y, target.x, target.y) < distance(best.x, best.y, target.x, target.y) ? member : best;
    }, null);
  }
  squad.talkState = 'approach';
  squad.envoyId = envoy.id;
  squad.challengeUntil = S.simTime + CHALLENGE_DURATION;
  squad.targetId = target.id;
  squad.alertUntil = 0;
  squad.lastAlertX = target.x;
  squad.lastAlertY = target.y;
  squad.approachBestDistance = distance(envoy.x, envoy.y, target.x, target.y);
  squad.approachStuck = 0;
  getSquadMembers(squad).forEach(function warnMember(member, index) {
    if (!member.ai) return;
    member.ai.targetId = null;
    member.ai.wait = 0;
    member.ai.think = 0.45 + index * 0.06;
    member.attackId = null;
  });
  pushLog('log.banditApproaching', { squad: t('squads.' + squad.id) }, 'normal');
  showToast('toast.banditApproaching', null, 'normal');
  return true;
}

export function clearSquadApproach(squad) {
  if (!squad) return;
  squad.talkState = null;
  squad.envoyId = null;
  squad.challengeUntil = 0;
  squad.approachStuck = 0;
}

export function startDialogue(unitId) {
  const bandit = typeof unitId === 'object' ? unitId : findUnit(unitId);
  const hero = getHero();
  if (!bandit || bandit.faction !== 'bandits' || bandit.state !== 'active') { showToast('toast.noTalkTarget', null); return false; }
  if (!hero || hero.state !== 'active') { showToast('toast.selectActive', null, 'danger'); return false; }
  if (distance(bandit.x, bandit.y, hero.x, hero.y) > DIALOGUE_RANGE) { showToast('toast.talkTooFar', null, 'danger'); return false; }
  const squad = S.squads[bandit.squadId];
  if (!squad || squad.brokenUntil > S.simTime) return false;
  if (squad.alertUntil > S.simTime) { showToast('toast.banditsHostile', null, 'danger'); return false; }
  if (isParleyActive(squad)) { showToast('toast.parleyActive', { seconds: Math.ceil(squad.parleyUntil - S.simTime) }, 'good'); return false; }
  hero.order = null; hero.attackId = null; hero.moving = false; hero.vx = 0; hero.vy = 0;
  squad.talkState = 'talking'; squad.envoyId = bandit.id; squad.challengeUntil = 0;
  getSquadMembers(squad).forEach(function freezeMember(member) {
    member.moving = false; member.moveSpeed = 0; member.vx = 0; member.vy = 0; member.attackId = null;
    if (member.ai) { member.ai.targetId = null; member.ai.wait = 0; }
  });
  S.dialogue = { banditId: bandit.id, node: 'start', resultKey: '', resultTone: '', hostile: false };
  S.dialogueWasPaused = S.paused;
  S.paused = true;
  S.ui.dialogueVersion = '';
  return true;
}

export function closeDialogue() {
  if (!S.dialogue) return;
  const bandit = findUnit(S.dialogue.banditId), squad = bandit ? S.squads[bandit.squadId] : null;
  if (squad && !isParleyActive(squad) && squad.alertUntil <= S.simTime) {
    clearSquadApproach(squad);
    squad.challengeCooldownUntil = S.simTime + 26;
    squad.targetId = null;
  }
  S.dialogue = null;
  S.paused = S.gameEnded ? true : !!S.dialogueWasPaused;
  S.dialogueWasPaused = false;
  S.ui.dialogueVersion = '';
}

export function tributeCost(squad) {
  return Math.max(2, activeSquadMembers(squad).length * 2 - 1);
}

export function peaceChance(hero, squad) {
  const level = getLevelInfo(hero).level, count = activeSquadMembers(squad).length || 1;
  const weapon = getWeapon(hero), morale = squad.morale === undefined ? 100 : squad.morale;
  return clamp(0.48 + level * 0.025 - count * 0.025 + (weapon.maxDmg || 4) * 0.0025 + (100 - morale) * 0.0015, 0.25, 0.86);
}

export function intimidateChance(hero, squad) {
  const level = getLevelInfo(hero).level, count = activeSquadMembers(squad).length || 1;
  const weapon = getWeapon(hero), morale = squad.morale === undefined ? 100 : squad.morale;
  const condition = hero.blood > 65 ? 0.06 : hero.blood > 30 ? 0.02 : -0.08;
  return clamp(0.22 + level * 0.035 + (weapon.maxDmg || 4) * 0.008 + (100 - morale) * 0.002 + condition - count * 0.025, 0.14, 0.88);
}

function makeTruce(squad, seconds, hero, xp, reasonKey) {
  squad.parleyUntil = S.simTime + seconds;
  squad.talkState = null; squad.envoyId = null;
  squad.challengeUntil = 0;
  squad.challengeCooldownUntil = 0;
  squad.alertUntil = 0;
  squad.targetId = null;
  getSquadMembers(squad).forEach(function calmMember(member) {
    member.order = null;
    member.attackId = null;
    if (member.ai) {
      member.ai.targetId = null;
      member.ai.wait = 0;
      member.ai.think = 0.2;
    }
  });
  const gained = grantXP(hero, xp, 'parley');
  pushLog('log.parley', { squad: t('squads.' + squad.id), seconds: seconds, xp: gained }, 'good');
  if (reasonKey) showToast(reasonKey, { seconds: seconds }, 'good');
}

function makeHostile(squad, bandit, hero) {
  squad.parleyUntil = 0;
  squad.talkState = null; squad.envoyId = null;
  squad.challengeUntil = 0;
  squad.challengeCooldownUntil = S.simTime + 30;
  alertSquad(squad.id, hero, bandit);
}

export function chooseDialogue(choiceId) {
  if (!S.dialogue) return { close: true };
  if (choiceId === 'close' || choiceId === 'leave') return { close: true };
  if (S.dialogue.node === 'result') return { close: true };
  const bandit = findUnit(S.dialogue.banditId), squad = bandit ? S.squads[bandit.squadId] : null, hero = getHero();
  if (!bandit || !squad || !hero) return { close: true };
  const cost = tributeCost(squad);

  if (choiceId === 'pass') {
    if (rnd() <= peaceChance(hero, squad)) {
      makeTruce(squad, 95, hero, 18, 'toast.parleyPass');
      S.dialogue.node = 'result'; S.dialogue.resultKey = 'dialog.result.passOk'; S.dialogue.resultTone = 'good';
    } else {
      S.dialogue.node = 'demand';
    }
  } else if (choiceId === 'pay') {
    if ((hero.inventory.scrap || 0) < cost) return { close: false };
    hero.inventory.scrap -= cost;
    const seconds = Math.min(170, 75 + activeSquadMembers(squad).length * 16);
    makeTruce(squad, seconds, hero, 14, 'toast.parleyPaid');
    S.dialogue.node = 'result'; S.dialogue.resultKey = 'dialog.result.payOk'; S.dialogue.resultTone = 'good';
  } else if (choiceId === 'intimidate') {
    if (rnd() <= intimidateChance(hero, squad)) {
      makeTruce(squad, 125, hero, 24, 'toast.parleyIntimidated');
      S.dialogue.node = 'result'; S.dialogue.resultKey = 'dialog.result.intimidateOk'; S.dialogue.resultTone = 'good';
    } else {
      makeHostile(squad, bandit, hero);
      S.dialogue.hostile = true; S.dialogue.node = 'result'; S.dialogue.resultKey = 'dialog.result.intimidateFail'; S.dialogue.resultTone = 'danger';
    }
  } else if (choiceId === 'refuse') {
    makeHostile(squad, bandit, hero);
    S.dialogue.hostile = true; S.dialogue.node = 'result'; S.dialogue.resultKey = 'dialog.result.refuse'; S.dialogue.resultTone = 'danger';
  } else {
    return { close: false };
  }
  S.ui.dialogueVersion = '';
  return { close: false };
}

export function getDialogueScene() {
  if (!S.dialogue) return null;
  const bandit = findUnit(S.dialogue.banditId), squad = bandit ? S.squads[bandit.squadId] : null, hero = getHero();
  if (!bandit || !squad || !hero) return null;
  const cost = tributeCost(squad), scrap = hero.inventory.scrap || 0;
  const canPay = scrap >= cost;
  const base = {
    bandit: bandit, squad: squad, hero: hero,
    squadName: t('squads.' + squad.id),
    morale: Math.round(squad.morale === undefined ? 100 : squad.morale),
    node: S.dialogue.node,
    textKey: S.dialogue.node === 'start' ? 'dialog.start' : S.dialogue.node === 'demand' ? 'dialog.demand' : S.dialogue.resultKey,
    tone: S.dialogue.resultTone || 'normal',
    choices: []
  };
  if (S.dialogue.node === 'start') {
    base.choices = [
      { id: 'pass', labelKey: 'dialog.choice.pass', hintKey: 'dialog.hint.pass', chance: Math.round(peaceChance(hero, squad) * 100), disabled: false },
      { id: 'pay', labelKey: 'dialog.choice.pay', vars: { cost: cost }, hintKey: 'dialog.hint.pay', disabled: !canPay, reason: t('dialog.needScrap', { cost: cost }) },
      { id: 'intimidate', labelKey: 'dialog.choice.intimidate', hintKey: 'dialog.hint.intimidate', chance: Math.round(intimidateChance(hero, squad) * 100), disabled: false },
      { id: 'leave', labelKey: 'dialog.choice.leave', hintKey: 'dialog.hint.leave', disabled: false }
    ];
  } else if (S.dialogue.node === 'demand') {
    base.choices = [
      { id: 'pay', labelKey: 'dialog.choice.pay', vars: { cost: cost }, hintKey: 'dialog.hint.pay', disabled: !canPay, reason: t('dialog.needScrap', { cost: cost }) },
      { id: 'intimidate', labelKey: 'dialog.choice.intimidate', hintKey: 'dialog.hint.intimidate', chance: Math.round(intimidateChance(hero, squad) * 100), disabled: false },
      { id: 'refuse', labelKey: 'dialog.choice.refuse', hintKey: 'dialog.hint.refuse', disabled: false },
      { id: 'leave', labelKey: 'dialog.choice.leave', hintKey: 'dialog.hint.leave', disabled: false }
    ];
  } else {
    base.choices = [{ id: 'close', labelKey: 'dialog.choice.close', hintKey: S.dialogue.hostile ? 'dialog.hint.hostileClose' : 'dialog.hint.close', disabled: false }];
  }
  return base;
}
