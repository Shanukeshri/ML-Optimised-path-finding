# Unified ML Pathfinding Implementation Plan

## Objective
To transform the current heuristic-based A* algorithm ("ML Optimised" visualizer) into a truly Machine Learning-guided search algorithm. We will introduce a PyTorch-based neural network that actively predicts traffic, prunes unnecessary roads, and adjusts distance heuristics on the fly during graph exploration.

---

## 1. The ML Architecture: `RouteOptimizerNet`
We will build a multi-task Multi-Layer Perceptron (MLP) in PyTorch that takes graph and spatial features as inputs and outputs three distinct predictions simultaneously.

### Model Inputs (Features)
For each node/edge being evaluated, we will extract a feature vector:
1. **Edge Length**: Raw physical distance of the road.
2. **Road Type (Highway/Residential)**: Encoded categorically (e.g., Highway=1.0, Residential=0.2).
3. **Bearing Delta**: The angle difference between the road's direction and the straight-line direction to the final destination.
4. **Distance to Goal**: Normalized Haversine distance from the current node to the destination.

### Model Outputs (Predictions)
The network will have three separate output heads:
1. **`traffic_multiplier` (Regression)**: Predicts a dynamic weight penalty (e.g., 1.0 to 3.0) simulating traffic based on road type.
2. **`keep_prob` (Classification)**: Predicts the probability (0.0 to 1.0) that this edge is part of the optimal path.
3. **`heuristic_adj` (Regression)**: Outputs a scaling factor to adjust the standard Haversine heuristic.

---

## 2. Integration into the Algorithm (`astar_tracked`)

The standard A* algorithm evaluates nodes using $f(n) = g(n) + h(n)$. We will modify this equation using our PyTorch model predictions.

### Step-by-Step Execution:
1. **Pop Node**: Pop the node $u$ with the lowest $f(u)$ from the Priority Queue.
2. **Feature Extraction**: For all neighboring edges $(u, v)$, extract the spatial features into a PyTorch Tensor.
3. **Batch Inference**: Pass the tensor through `RouteOptimizerNet` to get predictions for all neighboring edges at once.
4. **Apply ML Pruning**: 
   - If `keep_prob` < `0.15` (e.g., the road is going directly backwards), discard the edge immediately. Do not add to the queue.
5. **Apply Dynamic Weights**:
   - Calculate new cost: $g(v) = g(u) + (edge\_length \times traffic\_multiplier)$
6. **Apply Learned Heuristic**:
   - Calculate new heuristic: $h(v) = haversine\_distance \times heuristic\_adj$
7. **Push to Queue**: Push $v$ to the Priority Queue with $f(v) = g(v) + h(v)$.

---

## 3. Implementation Steps

### Phase 1: Define the PyTorch Model
- Create `RouteOptimizerNet` class in `ml-api/main.py`.
- Define the hidden layers and the three distinct output heads.
- Since we lack real-world traffic data for training, we will inject **"Sensible Defaults"** (hardcode the initial weights/biases) so the model acts intelligently out-of-the-box:
  - Strongly penalize long routes that head away from the destination.
  - Apply higher traffic multipliers to smaller residential roads.

### Phase 2: Feature Engineering pipeline
- Write a fast utility function `extract_edge_features(G, u, v, target)` that calculates bearing, road speed limit (from OSMnx `maxspeed` or road type), and distance.
- Convert these features into PyTorch tensors efficiently.

### Phase 3: Modify `astar_tracked`
- Update the inner loop of `astar_tracked` to perform batch inference on the neighbors using the model.
- Apply the pruning, weighting, and heuristic adjustments.
- Ensure `visited_paths` still correctly tracks the dynamically selected ML path for the frontend animation.

### Phase 4: Frontend Adjustments (Optional)
- Add a tooltip or dashboard metric in the UI that shows "Nodes Pruned by ML" or "Average Traffic Penalty Applied" to make the ML intervention visible to the user.

---

## 4. Expected Outcomes
- **Performance**: The ML-guided algorithm will evaluate fewer nodes than standard A* due to aggressive pruning of poor branches.
- **Accuracy**: The path may prefer highways and major roads instead of strictly the shortest physical distance, mimicking real GPS routing.
- **Visuals**: The frontend continuous line animation will look "smarter", actively avoiding dead ends rather than flooding them.
