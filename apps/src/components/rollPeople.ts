import { healthFlag, healthLines, type HealthQuestion } from '@gbtt/shared/studio/healthForm'
import type { FamilyProfile } from '@gbtt/shared/studio/firebase/liveFamily'
import type { LiveMember } from '@gbtt/shared/studio/firebase/liveMembers'
import type { RollPerson } from './RoleCallRoster'

/**
 * Roll call lists profiles, not logins. A household with no profiles yet
 * still appears as the login itself, so an existing member can be added.
 */
export function rollPeople(
  members: Pick<LiveMember, 'uid' | 'name' | 'limitations' | 'riskNotes'>[],
  profiles: FamilyProfile[],
  questions: HealthQuestion[],
): RollPerson[] {
  const byAccount = new Map<string, FamilyProfile[]>()
  for (const profile of profiles) {
    const list = byAccount.get(profile.accountUid) ?? []
    list.push(profile)
    byAccount.set(profile.accountUid, list)
  }

  const people: RollPerson[] = []
  const seen = new Set<string>()
  for (const member of members) {
    const group = byAccount.get(member.uid)
    if (!group?.length) {
      people.push({
        uid: member.uid,
        accountUid: member.uid,
        name: member.name,
        limitations: member.limitations,
        riskNotes: member.riskNotes,
      })
      continue
    }
    for (const profile of group) {
      seen.add(`${profile.accountUid}/${profile.id}`)
      people.push({
        uid: profile.id,
        accountUid: profile.accountUid,
        name: profile.name || member.name,
        limitations: profile.id === member.uid ? member.limitations : '',
        riskNotes: profile.id === member.uid ? member.riskNotes : '',
        healthFlag: healthFlag(questions, profile.answers),
        healthLines: healthLines(questions, profile.answers),
      })
    }
  }
  return people
}
