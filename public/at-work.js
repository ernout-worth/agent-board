// How many agents are at work (AB-133), counted in one place, so Home and Team say the same number.
export const atWork = (agents) => agents.filter((a) => a.state === 'work').length;
