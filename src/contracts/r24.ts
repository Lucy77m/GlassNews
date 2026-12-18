export interface StabilityState {
  safe:boolean
  unclean:boolean
  suspended:boolean
  fault:string
}

export interface HealthSummary {
  counts:Record<string,number>
  dbBytes:number
  walBytes:number
  rssMb:number
  events:{kind:string;time:string;severity:string}[]
  trend:number[]
}

export interface StabilityBridge {
  state():StabilityState
  subscribe(fn:()=>void):()=>void
  getHealth():Promise<HealthSummary>
  probeStorage(): Promise<boolean>
  preview(days:number):Promise<{rows:Record<string,number>;bytes:number}>
  run(days:number):Promise<boolean>
  list():Promise<string[]>
  restore(name:string):Promise<boolean>
  restart():Promise<void>
}
