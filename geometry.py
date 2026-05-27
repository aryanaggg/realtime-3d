"""
3D geometry generation and file export module
Creates Blender-compatible files from motion tracking data
"""

import numpy as np
from typing import List, Tuple
from pathlib import Path
from datetime import datetime
import struct
from config import config
from logger import setup_logger


logger = setup_logger(__name__)


class GeometryGenerator:
    """Generate 3D geometry from motion data"""
    
    @staticmethod
    def create_point_cloud(positions: List[np.ndarray]) -> Tuple[np.ndarray, np.ndarray]:
        """
        Create point cloud from positions
        
        Returns:
            vertices (Nx3), normals (Nx3)
        """
        if not positions:
            return np.array([]), np.array([])
        
        vertices = np.array(positions)
        
        # Calculate normals (pointing outward from center)
        center = np.mean(vertices, axis=0)
        normals = vertices - center
        normals = normals / (np.linalg.norm(normals, axis=1, keepdims=True) + 1e-10)
        
        return vertices, normals
    
    @staticmethod
    def create_path_line(positions: List[np.ndarray], width: float = 0.01) -> Tuple[np.ndarray, List[Tuple[int, int, int]]]:
        """
        Create line geometry from path with width (tube mesh)
        
        Returns:
            vertices (Nx3), faces (Mx3) - triangles
        """
        if len(positions) < 2:
            return np.array([]), []
        
        positions = np.array(positions)
        vertices = []
        faces = []
        
        # Create tube around path
        num_segments = 8  # Segments around the circle
        
        for i in range(len(positions) - 1):
            p1 = positions[i]
            p2 = positions[i + 1]
            
            # Direction vector
            direction = p2 - p1
            length = np.linalg.norm(direction)
            if length < 1e-10:
                continue
            direction = direction / length
            
            # Create perpendicular vectors for circle
            if abs(direction[0]) < 0.9:
                perpendicular = np.array([1, 0, 0])
            else:
                perpendicular = np.array([0, 1, 0])
            
            perpendicular = np.cross(direction, perpendicular)
            perpendicular = perpendicular / (np.linalg.norm(perpendicular) + 1e-10)
            
            binormal = np.cross(direction, perpendicular)
            binormal = binormal / (np.linalg.norm(binormal) + 1e-10)
            
            # Create circle vertices
            base_idx = len(vertices)
            for j in range(num_segments):
                angle = 2 * np.pi * j / num_segments
                offset = width * (np.cos(angle) * perpendicular + np.sin(angle) * binormal)
                
                # Vertices at p1 and p2
                vertices.append(p1 + offset)
                vertices.append(p2 + offset)
            
            # Create faces
            for j in range(num_segments):
                next_j = (j + 1) % num_segments
                
                # First triangle
                v0 = base_idx + j * 2
                v1 = base_idx + j * 2 + 1
                v2 = base_idx + next_j * 2
                faces.append((v0, v1, v2))
                
                # Second triangle
                v2 = base_idx + next_j * 2
                v3 = base_idx + next_j * 2 + 1
                v1 = base_idx + j * 2 + 1
                faces.append((v2, v3, v1))
        
        return np.array(vertices), faces
    
    @staticmethod
    def create_spheres(positions: List[np.ndarray], radius: float = 0.02, 
                      segments: int = 6) -> Tuple[np.ndarray, List[Tuple[int, int, int]]]:
        """
        Create sphere markers at each position
        
        Returns:
            vertices (Nx3), faces (Mx3)
        """
        if not positions:
            return np.array([]), []
        
        vertices = []
        faces = []
        
        for pos in positions:
            # Create sphere
            base_idx = len(vertices)
            
            # Top vertex
            vertices.append(pos + np.array([0, radius, 0]))
            top_idx = base_idx
            
            # Middle rings
            for i in range(1, segments):
                lat = np.pi * i / segments
                for j in range(segments * 2):
                    lon = 2 * np.pi * j / (segments * 2)
                    x = radius * np.sin(lat) * np.cos(lon)
                    y = radius * np.cos(lat)
                    z = radius * np.sin(lat) * np.sin(lon)
                    vertices.append(pos + np.array([x, y, z]))
            
            # Bottom vertex
            vertices.append(pos + np.array([0, -radius, 0]))
            bottom_idx = len(vertices) - 1
            
            # Create faces
            ring_size = segments * 2
            
            # Top cap
            for j in range(ring_size):
                next_j = (j + 1) % ring_size
                faces.append((top_idx, base_idx + 1 + j, base_idx + 1 + next_j))
            
            # Middle rings
            for i in range(1, segments - 1):
                for j in range(ring_size):
                    next_j = (j + 1) % ring_size
                    v0 = base_idx + 1 + (i - 1) * ring_size + j
                    v1 = base_idx + 1 + i * ring_size + j
                    v2 = base_idx + 1 + (i - 1) * ring_size + next_j
                    v3 = base_idx + 1 + i * ring_size + next_j
                    
                    faces.append((v0, v1, v2))
                    faces.append((v2, v1, v3))
            
            # Bottom cap
            last_ring_start = base_idx + 1 + (segments - 2) * ring_size
            for j in range(ring_size):
                next_j = (j + 1) % ring_size
                faces.append((last_ring_start + j, bottom_idx, last_ring_start + next_j))
        
        return np.array(vertices), faces


class FileExporter:
    """Export 3D data to various formats"""
    
    def __init__(self, output_dir: str = None):
        self.output_dir = Path(output_dir or config.export.OUTPUT_DIR / "models")
        self.output_dir.mkdir(exist_ok=True)
    
    def _get_filepath(self, name: str, extension: str) -> Path:
        """Get output file path"""
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        filename = f"{name}_{timestamp}.{extension}"
        return self.output_dir / filename
    
    def export_obj(self, vertices: np.ndarray, faces: List[Tuple[int, int, int]], 
                   name: str = "model") -> str:
        """
        Export to OBJ format (Wavefront)
        
        Args:
            vertices: Nx3 array of vertex positions
            faces: List of (v1, v2, v3) face indices
            name: Base name for file
        
        Returns:
            Filepath
        """
        filepath = self._get_filepath(name, "obj")
        
        try:
            with open(filepath, 'w') as f:
                # Write vertices
                for v in vertices:
                    f.write(f"v {v[0]:.6f} {v[1]:.6f} {v[2]:.6f}\n")
                
                # Write faces (OBJ uses 1-based indexing)
                for face in faces:
                    f.write(f"f {face[0]+1} {face[1]+1} {face[2]+1}\n")
            
            logger.info(f"Exported OBJ: {filepath}")
            return str(filepath)
        
        except Exception as e:
            logger.error(f"Error exporting OBJ: {e}")
            raise
    
    def export_ply(self, vertices: np.ndarray, faces: List[Tuple[int, int, int]], 
                   name: str = "model") -> str:
        """
        Export to PLY format (Stanford)
        
        Args:
            vertices: Nx3 array of vertex positions
            faces: List of (v1, v2, v3) face indices
            name: Base name for file
        
        Returns:
            Filepath
        """
        filepath = self._get_filepath(name, "ply")
        
        try:
            with open(filepath, 'wb') as f:
                # Header
                f.write(b"ply\n")
                f.write(b"format binary_little_endian 1.0\n")
                f.write(f"element vertex {len(vertices)}\n".encode())
                f.write(b"property float x\n")
                f.write(b"property float y\n")
                f.write(b"property float z\n")
                f.write(f"element face {len(faces)}\n".encode())
                f.write(b"property list uchar int vertex_indices\n")
                f.write(b"end_header\n")
                
                # Vertices
                for v in vertices:
                    f.write(struct.pack('<fff', v[0], v[1], v[2]))
                
                # Faces
                for face in faces:
                    f.write(struct.pack('<B', 3))  # 3 vertices per face
                    f.write(struct.pack('<III', face[0], face[1], face[2]))
            
            logger.info(f"Exported PLY: {filepath}")
            return str(filepath)
        
        except Exception as e:
            logger.error(f"Error exporting PLY: {e}")
            raise
    
    def export_stl(self, vertices: np.ndarray, faces: List[Tuple[int, int, int]], 
                   name: str = "model") -> str:
        """
        Export to STL format (binary)
        
        Args:
            vertices: Nx3 array of vertex positions
            faces: List of (v1, v2, v3) face indices
            name: Base name for file
        
        Returns:
            Filepath
        """
        filepath = self._get_filepath(name, "stl")
        
        try:
            with open(filepath, 'wb') as f:
                # Header (80 bytes)
                header = f"Motion path exported from Realtime 3D Tracker".ljust(80)
                f.write(header.encode()[:80])
                
                # Number of triangles
                f.write(struct.pack('<I', len(faces)))
                
                # Triangles
                for face in faces:
                    v1, v2, v3 = vertices[face[0]], vertices[face[1]], vertices[face[2]]
                    
                    # Calculate normal
                    edge1 = v2 - v1
                    edge2 = v3 - v1
                    normal = np.cross(edge1, edge2)
                    norm = np.linalg.norm(normal)
                    if norm > 0:
                        normal = normal / norm
                    else:
                        normal = np.array([0, 0, 1])
                    
                    # Write normal
                    f.write(struct.pack('<fff', normal[0], normal[1], normal[2]))
                    
                    # Write vertices
                    f.write(struct.pack('<fff', v1[0], v1[1], v1[2]))
                    f.write(struct.pack('<fff', v2[0], v2[1], v2[2]))
                    f.write(struct.pack('<fff', v3[0], v3[1], v3[2]))
                    
                    # Attribute byte count
                    f.write(struct.pack('<H', 0))
            
            logger.info(f"Exported STL: {filepath}")
            return str(filepath)
        
        except Exception as e:
            logger.error(f"Error exporting STL: {e}")
            raise
    
    def export_json(self, vertices: np.ndarray, faces: List[Tuple[int, int, int]], 
                    name: str = "model") -> str:
        """
        Export to JSON format (for Three.js or custom use)
        
        Args:
            vertices: Nx3 array of vertex positions
            faces: List of (v1, v2, v3) face indices
            name: Base name for file
        
        Returns:
            Filepath
        """
        import json
        
        filepath = self._get_filepath(name, "json")
        
        try:
            data = {
                "vertices": vertices.tolist(),
                "faces": [list(f) for f in faces],
                "name": name,
                "timestamp": datetime.now().isoformat()
            }
            
            with open(filepath, 'w') as f:
                json.dump(data, f, indent=2)
            
            logger.info(f"Exported JSON: {filepath}")
            return str(filepath)
        
        except Exception as e:
            logger.error(f"Error exporting JSON: {e}")
            raise
