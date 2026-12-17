import type { Descriptor } from "@typeonce/ritmo/Descriptor"
import type { Query, QueryBatch, QueryEntity, ReadAccess, WriteAccess } from "@typeonce/ritmo/Query"
import type { QueryIteration } from "@typeonce/ritmo/System"

/** One slot of one entity: read it, and through a write slot replace it. */
export interface ReadCell<V> {
  get(): V
}
export interface WriteCell<V> extends ReadCell<V> {
  set(value: V): void
  update(f: (current: V) => V): void
}

type Cell<A> =
  A extends WriteAccess<infer D> ? WriteCell<Descriptor.Value<D>> : A extends ReadAccess<infer D> ? ReadCell<Descriptor.Value<D>> : never

/** One entity a query matched: its id, and a cell per selected slot. */
export interface Match<Q extends Query.Any> {
  readonly entity: QueryEntity<Q>
  readonly data: { readonly [K in keyof Q["selection"]]: Cell<Q["selection"][K]> }
}

type Column = { [index: number]: unknown }

class SlotCell {
  private readonly column: Column
  private readonly index: number
  constructor(column: Column, index: number) {
    this.column = column
    this.index = index
  }
  get(): unknown {
    return this.column[this.index]
  }
  set(value: unknown): void {
    this.column[this.index] = value
  }
  update(f: (current: unknown) => unknown): void {
    this.column[this.index] = f(this.column[this.index])
  }
}

/** Project directly from ordered columns into the public view, without allocating cells. */
export function projectRows<Q extends Query.Any, T>(handle: QueryIteration<Q>, project: (batch: QueryBatch<Q>, i: number) => T): T[] {
  const rows: T[] = []
  handle.eachById((batch, i) => rows.push(project(batch, i)))
  return rows
}

/**
 * Systems needing mutable matches retain the simulation's original entity-id
 * order. Read only the declared slots. Batches have other enumerable fields.
 * Cells borrow the columns for the duration of this system run.
 */
export const matches = <Q extends Query.Any>(handle: QueryIteration<Q>, spec: NoInfer<Q>): Array<Match<Q>> => {
  const out: Array<Match<Q>> = []
  const slots = Object.keys(spec.selection)
  handle.eachById((batch, index) => {
    const columns = batch as unknown as Record<string, Column>
    const data: Record<string, SlotCell> = {}
    for (const slot of slots) data[slot] = new SlotCell(columns[slot]!, index)
    out.push({ entity: batch.entities[index]!, data } as unknown as Match<Q>)
  })
  return out
}
