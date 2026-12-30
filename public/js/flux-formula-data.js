/* The formula sheets, by subject (Physics, Chemistry, Maths …): one copy for
   the planner's Study tools (flux-toolbox.js reads window.FLUX_FORMULA_DATA)
   and the standalone Flux Formulae page. Moved out of flux-toolbox.js so a
   page without the planner can load the data alone.
   f is what the sheet shows. pad is the same formula written for the working
   pad on the Formulae page (one name per quantity, every × and bracket shown;
   dT is ΔT). A row without pad — a constant, a definition, a formula with ± or
   a sum in it — gets no "Use" button there. */
window.FLUX_FORMULA_DATA = {
  Physics: [
    { title:'Kinematics', items:[
      { f:'v = u + at', pad:'v = u + a*t', vars:['v = final velocity','u = initial velocity','a = acceleration','t = time'] },
      { f:'s = ut + ½at²', pad:'s = u*t + (1/2)*a*t^2', vars:['s = displacement'] },
      { f:'v² = u² + 2as', pad:'v^2 = u^2 + 2*a*s', vars:['uniformly accelerated motion'] },
      { f:'s = ½(u + v)t', pad:'s = (1/2)*(u + v)*t', vars:['average velocity form'] },
    ]},
    { title:'Dynamics', items:[
      { f:'F = ma', pad:'F = m*a', vars:['F = net force','m = mass','a = acceleration'] },
      { f:'p = mv', pad:'p = m*v', vars:['p = momentum'] },
      { f:'F = Δp / Δt', pad:'F = dp/dt', vars:['impulse form of N2L'] },
      { f:'Fᶠ ≤ μ·N',                    vars:['friction force · μ: coeff of friction · N: normal force'] },
    ]},
    { title:'Energy & Work', items:[
      { f:'W = F·d·cos θ', pad:'W = F*d*cos(θ)', vars:['W = work done'] },
      { f:'KE = ½mv²', pad:'KE = (1/2)*m*v^2', vars:['kinetic energy'] },
      { f:'PE = mgh', pad:'PE = m*g*h', vars:['gravitational PE'] },
      { f:'P = W/t = F·v', pad:'P = W/t', vars:['power'] },
      { f:'E = mc²', pad:'E = m*c^2', vars:['mass–energy equivalence (c ≈ 3 × 10⁸ m/s)'] },
    ]},
    { title:'Circular & Gravitation', items:[
      { f:'a_c = v²/r', pad:'a_c = v^2/r', vars:['centripetal acceleration'] },
      { f:'F_c = mv²/r', pad:'F_c = m*v^2/r', vars:['centripetal force'] },
      { f:'F = G·m₁m₂/r²', pad:'F = G*m_1*m_2/r^2', vars:['Newton\'s law of gravitation (G = 6.674 × 10⁻¹¹)'] },
      { f:'T² = (4π²/GM) · r³', pad:'T^2 = (4*pi^2/(G*M))*r^3', vars:['Kepler\'s 3rd law'] },
    ]},
    { title:'Waves & Sound', items:[
      { f:'v = fλ', pad:'v = f*λ', vars:['wave speed = frequency × wavelength'] },
      { f:'f\' = f · (v ± v_o)/(v ∓ v_s)', vars:['Doppler effect'] },
      { f:'β = 10·log₁₀(I/I₀)', pad:'β = 10*log(I/I_0)', vars:['sound intensity level (dB), I₀ = 10⁻¹² W/m²'] },
    ]},
    { title:'Electricity & Magnetism', items:[
      { f:'V = IR', pad:'V = I*R', vars:['Ohm\'s law'] },
      { f:'P = IV = I²R = V²/R', pad:'P = I*V', vars:['electrical power'] },
      { f:'F = qE', pad:'F = q*E', vars:['electric force on a charge'] },
      { f:'F = qv × B', pad:'F = q*v*B', vars:['magnetic force on a moving charge'] },
      { f:'E = kq/r²', pad:'E = k*q/r^2', vars:['field of a point charge (k ≈ 8.99 × 10⁹)'] },
      { f:'C = Q/V', pad:'C = Q/V', vars:['capacitance'] },
    ]},
    { title:'Thermodynamics', items:[
      { f:'Q = mcΔT', pad:'Q = m*c*dT', vars:['heat required to change temperature'] },
      { f:'Q = mL', pad:'Q = m*L', vars:['heat for phase change; L = latent heat'] },
      { f:'ΔU = Q − W', pad:'dU = Q - W', vars:['1st law of thermodynamics'] },
      { f:'PV = nRT', pad:'P*V = n*R*T', vars:['ideal gas law (R = 8.314 J/mol·K)'] },
    ]},
    { title:'Constants', items:[
      { f:'c = 2.998 × 10⁸ m/s',        vars:['speed of light in vacuum'] },
      /* Resolved at render time from the student's programme — DP is marked
         against 9.8 and MYP against 10, so a sheet that states one number is
         wrong for half its readers. See fluxGravityRow().
         The previous entry read "g = 10.0000 m/s²": not only the MYP value
         shown to everyone, but carrying four decimals of precision that no
         syllabus claims. */
      { gravity:true, f:'', vars:[] },
      { f:'N_A = 6.022 × 10²³ /mol',     vars:['Avogadro\'s number'] },
      { f:'h = 6.626 × 10⁻³⁴ J·s',       vars:['Planck constant'] },
      { f:'e = 1.602 × 10⁻¹⁹ C',         vars:['elementary charge'] },
      { f:'k_B = 1.381 × 10⁻²³ J/K',     vars:['Boltzmann constant'] },
    ]},
  ],
  Chemistry: [
    { title:'Stoichiometry', items:[
      { f:'n = m / M', pad:'n = m/M', vars:['n = moles, m = mass, M = molar mass'] },
      { f:'n = V / 22.4 L', pad:'n = V/22.4', vars:['moles of gas at STP'] },
      { f:'c = n / V', pad:'c = n/V', vars:['molarity (mol/L)'] },
      { f:'% yield = actual/theoretical × 100', pad:'yield = actual/theoretical*100', vars:[] },
    ]},
    { title:'Gas Laws', items:[
      { f:'PV = nRT', pad:'P*V = n*R*T', vars:['ideal gas law (R = 0.0821 L·atm/mol·K)'] },
      { f:'P₁V₁/T₁ = P₂V₂/T₂', pad:'P_1*V_1/T_1 = P_2*V_2/T_2', vars:['combined gas law'] },
      { f:'P_total = Σ P_i',             vars:['Dalton\'s law of partial pressures'] },
    ]},
    { title:'Acids & Bases', items:[
      { f:'pH = −log[H⁺]',               vars:['pH definition'] },
      { f:'pOH = −log[OH⁻]',             vars:[] },
      { f:'pH + pOH = 14', pad:'pH + pOH = 14', vars:['at 25 °C'] },
      { f:'K_w = [H⁺][OH⁻] = 10⁻¹⁴',     vars:[] },
      { f:'pH = pKa + log([A⁻]/[HA])',   vars:['Henderson–Hasselbalch'] },
    ]},
    { title:'Thermochemistry', items:[
      { f:'q = mcΔT', pad:'q = m*c*dT', vars:['heat capacity calculation'] },
      { f:'ΔH = Σ ΔH_f(products) − Σ ΔH_f(reactants)', vars:['Hess\'s law shortcut'] },
      { f:'ΔG = ΔH − TΔS', pad:'dG = dH - T*dS', vars:['Gibbs free energy'] },
    ]},
    { title:'Kinetics & Equilibrium', items:[
      { f:'rate = k[A]ᵐ[B]ⁿ',             vars:['generic rate law'] },
      { f:'k = A·e^(−Eₐ/RT)', pad:'k = A*exp(-E_a/(R*T))', vars:['Arrhenius equation'] },
      { f:'K = [products]/[reactants]',  vars:['equilibrium constant (powered by stoichiometry)'] },
      { f:'Q vs. K determines shift',     vars:['Q < K → forward; Q > K → reverse'] },
    ]},
    { title:'Electrochemistry', items:[
      { f:'E° = E°(cathode) − E°(anode)', pad:'E = E_cathode - E_anode', vars:['cell potential'] },
      { f:'ΔG° = −nFE°', pad:'dG = -n*F*E', vars:['Gibbs from cell potential (F = 96485)'] },
      { f:'E = E° − (RT/nF) ln Q', pad:'E = E_0 - (R*T/(n*F))*ln(Q)', vars:['Nernst equation'] },
    ]},
  ],
  Biology: [
    { title:'Cell & Molecular', items:[
      { f:'S/V ratio = surface/volume', pad:'ratio = surface/volume', vars:['why cells divide when too big'] },
      { f:'Water potential Ψ = Ψ_s + Ψ_p', pad:'Ψ = Ψ_s + Ψ_p', vars:['Ψ_s: solute; Ψ_p: pressure'] },
      { f:'Q₁₀ = rate(T+10)/rate(T)',    vars:['temperature coefficient of rates'] },
    ]},
    { title:'Genetics', items:[
      { f:'p² + 2pq + q² = 1', pad:'p^2 + 2*p*q + q^2 = 1', vars:['Hardy–Weinberg genotype freq.'] },
      { f:'p + q = 1', pad:'p + q = 1', vars:['Hardy–Weinberg allele freq.'] },
      { f:'χ² = Σ (O − E)² / E',          vars:['chi-square test statistic'] },
    ]},
    { title:'Ecology', items:[
      { f:'dN/dt = rN', pad:'dN/dt = r*N', vars:['exponential growth'] },
      { f:'dN/dt = rN · (K−N)/K', pad:'dN/dt = r*N*(K - N)/K', vars:['logistic growth; K = carrying capacity'] },
      { f:'λ = N_{t+1} / N_t', pad:'λ = N_next/N_t', vars:['finite rate of increase'] },
      { f:'Productivity transfer ≈ 10%',  vars:['energy flow between trophic levels'] },
    ]},
    { title:'Body & Homeostasis', items:[
      { f:'BMI = mass(kg) / height(m)²', pad:'BMI = mass/height^2', vars:['Body Mass Index'] },
      { f:'MAP ≈ DP + ⅓(SP − DP)', pad:'MAP = DP + (1/3)*(SP - DP)', vars:['mean arterial pressure'] },
      { f:'Ficks: VO₂ = Q × (CaO₂ − CvO₂)', pad:'VO2 = Q*(CaO2 - CvO2)', vars:['oxygen uptake (Q = cardiac output)'] },
    ]},
  ],
};
