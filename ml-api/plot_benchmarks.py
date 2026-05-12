import json
import matplotlib.pyplot as plt
import numpy as np

def plot_benchmarks():
    try:
        with open('benchmark_report.json', 'r') as f:
            results = json.load(f)
    except FileNotFoundError:
        print("Run benchmark.py first to generate benchmark_report.json")
        return

    pairs = [str(r['pair']) for r in results]
    
    # 1. Nodes Explored
    d_nodes = [r['dijkstra']['nodes_explored'] for r in results]
    a_nodes = [r['astar']['nodes_explored'] for r in results]
    m_nodes = [r['ml_astar']['nodes_explored'] for r in results]
    
    x = np.arange(len(pairs))
    width = 0.25
    
    fig, ax = plt.subplots(figsize=(10, 6))
    ax.bar(x - width, d_nodes, width, label='Dijkstra')
    ax.bar(x, a_nodes, width, label='Standard A*')
    ax.bar(x + width, m_nodes, width, label='ML-Optimized A*')
    
    ax.set_ylabel('Nodes Explored')
    ax.set_title('Nodes Explored by Algorithm')
    ax.set_xticks(x)
    ax.set_xticklabels([f"Pair {p}" for p in pairs])
    ax.legend()
    plt.savefig('nodes_explored_chart.png')
    print("Saved nodes_explored_chart.png")
    
    # 2. ETA Comparison
    fig2, ax2 = plt.subplots(figsize=(10, 6))
    d_eta = [r['dijkstra']['eta_sec'] for r in results]
    a_eta = [r['astar']['eta_sec'] for r in results]
    m_eta = [r['ml_astar']['eta_sec'] for r in results]
    
    ax2.bar(x - width, d_eta, width, label='Dijkstra')
    ax2.bar(x, a_eta, width, label='Standard A*')
    ax2.bar(x + width, m_eta, width, label='ML-Optimized A*')
    
    ax2.set_ylabel('Estimated Travel Time (sec)')
    ax2.set_title('ETA by Algorithm')
    ax2.set_xticks(x)
    ax2.set_xticklabels([f"Pair {p}" for p in pairs])
    ax2.legend()
    plt.savefig('eta_chart.png')
    print("Saved eta_chart.png")
    
    # 3. Turns Comparison
    fig3, ax3 = plt.subplots(figsize=(10, 6))
    d_turns = [r['dijkstra']['turns'] for r in results]
    a_turns = [r['astar']['turns'] for r in results]
    m_turns = [r['ml_astar']['turns'] for r in results]
    
    ax3.bar(x - width, d_turns, width, label='Dijkstra')
    ax3.bar(x, a_turns, width, label='Standard A*')
    ax3.bar(x + width, m_turns, width, label='ML-Optimized A*')
    
    ax3.set_ylabel('Total Number of Turns')
    ax3.set_title('Turns by Algorithm')
    ax3.set_xticks(x)
    ax3.set_xticklabels([f"Pair {p}" for p in pairs])
    ax3.legend()
    plt.savefig('turns_chart.png')
    print("Saved turns_chart.png")

if __name__ == "__main__":
    plot_benchmarks()
