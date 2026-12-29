// Planning allowances per trip. The Luton reserve is not bookable space.
export const capacities=Object.freeze({Transit:7,Luton:20})
export const planningVolume=n=>Number.isFinite(n)&&n>0?Math.ceil(n*100-1e-8)/100:0
export function vehicleFor(volume){
 const n=planningVolume(volume)
 if(!n)return ''
 if(n<=capacities.Transit)return 'Transit'
 if(n<=capacities.Luton)return 'Luton'
 return 'Review multiple trips or vans'
}
export function spaceFor(p){
 // Never sum a photographed load and an item list describing the same move.
 return Math.max(planningVolume(p.volume),planningVolume(p.space),planningVolume(p.visual?.upper))
}
export function planningText(p){
 const need=spaceFor(p)
 const van=vehicleFor(need)
 if(p.visual?.manual)return 'Review the photographed inventory with the team'
 if(!van)return 'Check volume before choosing a van'
 const fit=capacities[van]?van+' candidate · '+capacities[van]+' m³ per trip':van
 return fit+(need>p.volume?' · allow '+need+' m³':'')
}
