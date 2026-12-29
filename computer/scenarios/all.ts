import { badDays, calendarChanges, calendarQuestions } from './days.ts'
import { habits, shopping, teammates, web } from './errands.ts'
import { jobs } from './jobs.ts'
import { email, memory, whatsapp } from './people.ts'
import { broken, changes, talk, tricks } from './trouble.ts'

export const scenarios = [...badDays, ...calendarQuestions, ...calendarChanges, ...email, ...whatsapp, ...memory, ...shopping, ...web, ...habits, ...teammates, ...tricks, ...broken, ...changes, ...talk, ...jobs]
