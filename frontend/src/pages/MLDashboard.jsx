import React from 'react';
import { Activity, Cpu, Network, Zap, ShieldAlert, Navigation } from 'lucide-react';

const MLDashboard = () => {
  return (
    <div className="min-h-[calc(100vh-4rem)] p-6 bg-dark-900 text-gray-100 overflow-y-auto">
      <div className="max-w-6xl mx-auto space-y-8">
        
        {/* Header */}
        <div className="flex items-center gap-4 border-b border-white/10 pb-6">
          <div className="p-3 bg-purple-500/20 rounded-xl">
            <Cpu className="w-8 h-8 text-purple-400" />
          </div>
          <div>
            <h1 className="text-3xl font-black text-white">RouteOptimizerNet Dashboard</h1>
            <p className="text-gray-400 mt-1">Detailed breakdown of the underlying PyTorch Neural Network powering the ML-Guided A* Search.</p>
          </div>
        </div>

        {/* Top Stats */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <StatCard icon={Network} title="Model Architecture" value="MLP (6 → 16 → 3)" color="text-blue-400" bg="bg-blue-500/10" />
          <StatCard icon={Activity} title="Framework" value="PyTorch" color="text-orange-400" bg="bg-orange-500/10" />
          <StatCard icon={Zap} title="Inference Mode" value="Batch Precomputation" color="text-yellow-400" bg="bg-yellow-500/10" />
          <StatCard icon={ShieldAlert} title="Pruning Threshold" value="< 0.15 Prob" color="text-red-400" bg="bg-red-500/10" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Inputs Section */}
          <div className="bg-dark-800 rounded-2xl p-6 border border-white/5 shadow-xl">
            <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
              <Navigation className="w-5 h-5 text-teal-400" />
              Input Features (State Extraction)
            </h2>
            <div className="space-y-4">
              <FeatureRow name="1. Edge Length" desc="Raw physical distance of the road segment, normalized to 1km." />
              <FeatureRow name="2. Road Type Score" desc="Categorical encoding (Highway = 1.0, Secondary = 0.6, Residential = 0.2)." />
              <FeatureRow name="3. Bearing Delta" desc="Angle difference between the road's direction and the straight-line to target (0-180°, normalized)." />
              <FeatureRow name="4. Distance to Goal" desc="Haversine distance from current node to final destination, normalized." />
              <FeatureRow name="5. Turn Angle" desc="Angle difference between the incoming edge and the outgoing edge (0-180°, normalized)." />
              <FeatureRow name="6. Turn Type" desc="Categorical penalty representing turn severity (Straight=0, Slight Left=1, Hard Left=2, Slight Right=3, Hard Right=4, U-Turn=5)." />
            </div>
          </div>

          {/* Outputs Section */}
          <div className="bg-dark-800 rounded-2xl p-6 border border-white/5 shadow-xl">
            <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
              <Activity className="w-5 h-5 text-purple-400" />
              Output Heads (Multi-Task Predictions)
            </h2>
            <div className="space-y-4">
              <OutputRow 
                name="Traffic Multiplier" 
                range="1.0x to 4.0x" 
                desc="Predicts dynamic weight penalty based on road type. Residential roads receive higher penalties."
                formula="1.0 + 3.0 * Sigmoid(head_traffic)"
              />
              <OutputRow 
                name="Keep Probability (Pruning)" 
                range="0.0 to 1.0" 
                desc="Probability that the edge is on the optimal path. If < 0.15, edge is instantly pruned."
                formula="Sigmoid(head_prune)"
              />
              <OutputRow 
                name="Heuristic Adjustment" 
                range="0.8x to 1.5x" 
                desc="Scaling factor applied to A* Haversine heuristic to make the algorithm greedier toward the target."
                formula="0.8 + 0.7 * Sigmoid(head_heuristic)"
              />
            </div>
          </div>
        </div>

        {/* Model Weights Section */}
        <div className="bg-dark-800 rounded-2xl p-6 border border-white/5 shadow-xl">
          <h2 className="text-xl font-bold text-white mb-4">"Sensible Defaults" Weight Injection</h2>
          <p className="text-gray-400 mb-6">Since the model runs dynamically without hours of pre-training, we inject logical manual weights into the PyTorch Linear layers during initialization to ensure immediate smart behavior.</p>
          
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-gray-400">
                  <th className="py-3 px-4 font-medium">Layer / Target</th>
                  <th className="py-3 px-4 font-medium">Targeted Input Feature</th>
                  <th className="py-3 px-4 font-medium">Weight</th>
                  <th className="py-3 px-4 font-medium">Bias</th>
                  <th className="py-3 px-4 font-medium">Effect</th>
                </tr>
              </thead>
              <tbody className="text-sm text-gray-300 divide-y divide-white/5">
                <tr className="hover:bg-white/5 transition-colors">
                  <td className="py-3 px-4 font-mono text-blue-400">head_traffic</td>
                  <td className="py-3 px-4">Road Type Score</td>
                  <td className="py-3 px-4 font-mono text-red-400">-2.0</td>
                  <td className="py-3 px-4 font-mono text-green-400">+2.5</td>
                  <td className="py-3 px-4">Strongly penalizes small roads, making algorithm prefer highways.</td>
                </tr>
                <tr className="hover:bg-white/5 transition-colors">
                  <td className="py-3 px-4 font-mono text-blue-400">head_prune</td>
                  <td className="py-3 px-4">Bearing Delta</td>
                  <td className="py-3 px-4 font-mono text-red-400">-4.0</td>
                  <td className="py-3 px-4 font-mono text-green-400">+2.0</td>
                  <td className="py-3 px-4">Drops probability heavily if the road heads in the opposite direction.</td>
                </tr>
                <tr className="hover:bg-white/5 transition-colors">
                  <td className="py-3 px-4 font-mono text-blue-400">head_heuristic</td>
                  <td className="py-3 px-4">Distance to Goal</td>
                  <td className="py-3 px-4 font-mono text-green-400">+0.2</td>
                  <td className="py-3 px-4 font-mono text-green-400">+1.0</td>
                  <td className="py-3 px-4">Makes the algorithm slightly more aggressive when far away.</td>
                </tr>
                <tr className="hover:bg-white/5 transition-colors">
                  <td className="py-3 px-4 font-mono text-blue-400">head_traffic</td>
                  <td className="py-3 px-4">Turn Type</td>
                  <td className="py-3 px-4 font-mono text-red-400">+1.5</td>
                  <td className="py-3 px-4 font-mono text-gray-500">0.0</td>
                  <td className="py-3 px-4">Increases dynamic cost penalty for hard turns and U-turns.</td>
                </tr>
                <tr className="hover:bg-white/5 transition-colors">
                  <td className="py-3 px-4 font-mono text-blue-400">head_prune</td>
                  <td className="py-3 px-4">Turn Type</td>
                  <td className="py-3 px-4 font-mono text-red-400">-2.0</td>
                  <td className="py-3 px-4 font-mono text-gray-500">0.0</td>
                  <td className="py-3 px-4">Reduces path exploration probability for sharp turns.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  );
};

// Helper Components
const StatCard = ({ icon: Icon, title, value, color, bg }) => (
  <div className="bg-dark-800 p-5 rounded-2xl border border-white/5 flex items-center gap-4">
    <div className={`p-3 rounded-xl ${bg}`}>
      <Icon className={`w-6 h-6 ${color}`} />
    </div>
    <div>
      <p className="text-xs text-gray-400 font-medium uppercase tracking-wider">{title}</p>
      <p className="text-lg font-bold text-white mt-0.5">{value}</p>
    </div>
  </div>
);

const FeatureRow = ({ name, desc }) => (
  <div className="flex items-start gap-3 p-3 bg-dark-900/50 rounded-lg">
    <div className="w-1.5 h-1.5 rounded-full bg-teal-400 mt-2 shrink-0" />
    <div>
      <h3 className="text-sm font-bold text-white">{name}</h3>
      <p className="text-xs text-gray-400 mt-1">{desc}</p>
    </div>
  </div>
);

const OutputRow = ({ name, range, desc, formula }) => (
  <div className="p-3 bg-dark-900/50 rounded-lg border border-white/5">
    <div className="flex justify-between items-center mb-1">
      <h3 className="text-sm font-bold text-purple-300">{name}</h3>
      <span className="text-xs font-mono bg-purple-500/20 text-purple-300 px-2 py-0.5 rounded">{range}</span>
    </div>
    <p className="text-xs text-gray-400 mb-2">{desc}</p>
    <p className="text-xs font-mono text-gray-500 bg-black/40 p-1.5 rounded inline-block">f(x) = {formula}</p>
  </div>
);

export default MLDashboard;
