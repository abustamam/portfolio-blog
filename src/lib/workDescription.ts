// The meta description of a work page: a flagship case study with an outcome
// says the outcome; every other entry says role, company and period, and a
// non-flagship entry with skills adds up to four of them.
export interface WorkDescriptionInput {
  flagship?: boolean;
  outcome?: string;
  role: string;
  company: string;
  period: string;
  skills: string[];
}

export function workDescription({ flagship, outcome, role, company, period, skills }: WorkDescriptionInput): string {
  const worked = !flagship && skills.length > 0 ? ` Worked with ${skills.slice(0, 4).join(', ')}.` : '';
  return flagship && outcome ? outcome : `${role} at ${company}. ${period}.${worked}`;
}
