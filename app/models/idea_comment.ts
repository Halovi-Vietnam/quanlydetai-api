import { DateTime } from 'luxon'
import { BaseModel, column, belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Idea from '#models/idea'
import User from '#models/user'

export default class IdeaComment extends BaseModel {
  static table = 'idea_comments'

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare ideaId: number

  @column()
  declare userId: number

  @column()
  declare parentId: number | null

  @column()
  declare content: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => Idea, { foreignKey: 'ideaId' })
  declare idea: BelongsTo<typeof Idea>

  @belongsTo(() => User, { foreignKey: 'userId' })
  declare user: BelongsTo<typeof User>
}
