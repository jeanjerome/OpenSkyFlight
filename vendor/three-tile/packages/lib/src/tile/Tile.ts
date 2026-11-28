/**
 *@description: LOD Tile
 *@author: 郭江峰
 *@date: 2025-05-01
 */

import {
	BaseEvent,
	Box3,
	Box3Helper,
	Camera,
	Matrix4,
	Mesh,
	Object3D,
	Object3DEventMap,
	Raycaster,
	Vector3,
} from "three";
import { ITileLoader } from "./ITileLoader";
import { FrustumEx } from "./FrustumEx";
import { createChildren, LODAction, LODEvaluate } from "./util";
import { curvatureDrop } from "./curvature";

/** 相机世界坐标 */
const cameraWorldPosition = new Vector3();
/** Point on the ground (y≈0) where the camera forward ray intersects — view center */
const viewCenterGround = new Vector3();
/** Radius around viewCenterGround within which hi-res boost applies */
let viewCenterRadius = 1;
/** 场景视锥体 */
const frustum = new FrustumEx();
/** 临时变量 */
const tempMat4 = new Matrix4();
const tempVec3 = new Vector3();
const curvedBox = new Box3();

/** 瓦片更新参数类型 */
export type TileUpdateParames = {
	/** 相机 */
	camera: Camera;
	/** 瓦片加载器 */
	loader: ITileLoader;
	/** 最小层级 */
	minLevel: number;
	/** 最大层级 */
	maxLevel: number;
	/**
	 * Highest level the subdivision of a tile (x, y, z) may reach, when it
	 * depends on the place (finer detail around some areas); maxLevel elsewhere
	 */
	maxLevelOf?: ((x: number, y: number, z: number) => number) | null;
	/** 瓦片LOD阈值 */
	LODThreshold: number;
};

/**
 * 瓦片事件映射类型，为了便于使用，所有事件均由根瓦片发出
 */
interface TTileEventMap extends Object3DEventMap {
	/** 瓦片创建事件 */
	"tile-created": BaseEvent & { tile: Tile };
	/** 瓦片加载完成事件 */
	"tile-loaded": BaseEvent & { tile: Tile };
	/** 瓦片卸载事件 */
	"tile-unload": BaseEvent & { tile: Tile };
	/** 瓦片可视状态改变事件 */
	"tile-visible-changed": BaseEvent & { tile: Tile; visible: boolean };
}

/**
 * 动态LOD（DLOD）地图瓦片类，用于表示地图中的一块瓦片，瓦片可以包含子瓦片，以四叉树方式管理。
 */
export class Tile extends Object3D<TTileEventMap> {
	/** Tiles whose elevation loads at the same time, in every map */
	public static maxLoads = 10;

	/**
	 * Whether LOD distances are measured to the tile centre at the tile's mean
	 * elevation, once loaded, instead of at sea level: over high ground the
	 * tiles under a low camera then refine as they would over the sea
	 */
	public static lodFromGround = false;

	/** 瓦片x坐标 */
	public readonly x: number;
	/** 瓦片y坐标 */
	public readonly y: number;
	/** 瓦片层级 */
	public readonly z: number;

	/** 是否为瓦片 */
	public readonly isTile = true;

	/** 瓦片是否正在加载中 */
	private _isLoading = false;

	/** 根瓦片 */
	private _root: Tile = this;

	/** 瓦片距离检测点世界坐标 */
	private _checkPoint: Vector3 = new Vector3();

	/* 瓦片在世界坐标系中的大小*/
	private _sizeInWorld = -1;

	/** 瓦片包围盒（世界坐标） */
	private _bbox: Box3 | null = null;

	/**
	 * Blend of the drawn surface from the parent's (0) to the tile's own (1).
	 * Tiles replacing their parent start on its surface and morph to their own;
	 * tiles giving way to their parent morph back to its surface first: the
	 * relief does not pop as the level of detail changes (see TerrariumTSL).
	 */
	public morph = 1;

	/** Whether this tile, or one of its ancestors, merges its children back into itself */
	private _merging = false;

	/** 瓦片模型 */
	private _model: Mesh | undefined;
	public get model() {
		return this._model;
	}
	/** 子瓦片 */
	private _subTiles: Tile[] | undefined;
	public get subTiles() {
		return this._subTiles;
	}

	/** Whether the tile's data is loading */
	public get isLoading() {
		return this._isLoading;
	}

	/** Tile centre at its mean elevation, once loaded (see Tile.lodFromGround) */
	private _groundPoint: Vector3 | null = null;

	/** 瓦片到相机的距离比例，用于 LOD 评估，值越小瓦片越密集 */
	public get distRatio() {
		const checkPoint = (Tile.lodFromGround && this._groundPoint) || this._checkPoint;
		const distToCamera = cameraWorldPosition.distanceTo(checkPoint);
		const ratio = distToCamera / this._sizeInWorld;
		return this.inFrustum ? ratio * 0.8 : ratio * 2;
	}

	/** Factor [0,1] indicating how close this tile is to the view center ground point (1 = at center, 0 = beyond radius) */
	public get viewCenterFactor(): number {
		const dx = this._checkPoint.x - viewCenterGround.x;
		const dz = this._checkPoint.z - viewCenterGround.z;
		const dist = Math.sqrt(dx * dx + dz * dz);
		return Math.max(0, Math.min(1, 1 - dist / viewCenterRadius));
	}

	/**
	 * 瓦片是否在视锥体内. The bounds are lowered by the curvature of the Earth
	 * around the camera, as the GPU lowers the terrain: from the drop at the
	 * nearest point of the tile for the top to the drop at its farthest corner
	 * for the bottom.
	 */
	public get inFrustum(): boolean {
		if (!this._bbox) return false;
		const { min, max } = this._bbox;
		const cx = cameraWorldPosition.x;
		const cz = cameraWorldPosition.z;
		const nearX = Math.max(min.x - cx, 0, cx - max.x);
		const nearZ = Math.max(min.z - cz, 0, cz - max.z);
		const farX = Math.max(Math.abs(min.x - cx), Math.abs(max.x - cx));
		const farZ = Math.max(Math.abs(min.z - cz), Math.abs(max.z - cz));
		curvedBox.min.set(min.x, min.y - curvatureDrop(Math.hypot(farX, farZ)), min.z);
		curvedBox.max.set(max.x, max.y - curvatureDrop(Math.hypot(nearX, nearZ)), max.z);
		return frustum.intersectsBox(curvedBox);
	}

	/** 是否为叶子瓦片 */
	public get isLeaf(): boolean {
		return !this.subTiles;
	}

	/** 取得瓦片是否显示 */
	public get showing(): boolean {
		return !!this.model?.visible;
	}

	/** 设置瓦片是否显示 */
	public set showing(value) {
		if (this.model) {
			if (value) {
				this.model.castShadow = this._root.castShadow;
				this.model.receiveShadow = this._root.receiveShadow;
			}
			if (value != this.showing) {
				this.model.traverse(child => child.layers.set(value ? 0 : 31));
				this.model.visible = value;
				this._root.dispatchEvent({ type: "tile-visible-changed", tile: this, visible: value });
			}
		} else {
			console.assert(!value);
		}
	}

	// 是否更新材质
	private _updateMaterial = false;
	// 是否更新几何体
	private _updateGeometry = false;

	private get _isDirty(): boolean {
		return !!this.model && (this._updateMaterial || this._updateGeometry);
	}

	/**
	 * 构造函数
	 * @param x - 瓦片X坐标，默认：0
	 * @param y - 瓦片Y坐标，默认：0
	 * @param z - 瓦片层级，默认：0
	 */
	public constructor(x = 0, y = 0, z = 0) {
		super();
		this.x = x;
		this.y = y;
		this.z = z;
		this.name = `Tile ${z}-${x}-${y}`;
		this.up.set(0, 0, 1);
		this.matrixAutoUpdate = false;
	}

	/**
	 * 瓦片射线检测，仅检测视锥体中的瓦片
	 */
	public raycast(_raycaster: Raycaster) {
		return this.inFrustum;
	}

	/**
	 * 计算瓦片checkpoint、bbox、size
	 */
	private computeTileSize(debug: number) {
		// 瓦片包围盒-世界坐标
		this._bbox = new Box3(new Vector3(-0.5, -0.5), new Vector3(0.5, 0.5)).applyMatrix4(this.matrixWorld);
		// 距离检测点-瓦片中心世界坐标
		// LOD distances are measured to the tile centre at sea level: LODThreshold is
		// tuned for that. Measuring to the highest point of the tile refines mountain
		// tiles further (about 10 % more draw calls) with no visible gain under the fog.
		this._checkPoint = new Vector3().applyMatrix4(this.matrixWorld);
		// 瓦片大小-对角线长度
		this._sizeInWorld = this._bbox.getSize(tempVec3).length();
		console.assert(this._sizeInWorld > 10);
		// 增大包围盒高度（-300到90000米）
		this._bbox.min.setY(-300);
		this._bbox.max.setY(9000);

		// 添加瓦片调试瓦围盒
		if (debug > 1) {
			// 包围盒局地坐标
			const box = this._bbox.clone().applyMatrix4(this.matrixWorld.clone().invert());
			const boxMesh = new Box3Helper(box, 0xff000);
			boxMesh.name = "tilebox";
			this.add(boxMesh);
		}

		return this._sizeInWorld;
	}

	/**
	 * 瓦片更新，该函数在每帧渲染中被调用
	 * @param params 瓦片加载参数
	 */
	public update(params: TileUpdateParames) {
		// （没有父瓦片||模型正在加载）时不进行更新
		if (!this.parent || this._isLoading) {
			return;
		}

		// 设置根瓦片
		if (this.parent instanceof Tile) {
			this._root = this.parent._root;
		}
		console.assert(this._root.z === 0);

		const { loader, minLevel, camera } = params;

		// 如果是根瓦片，则计算一次视锥体和摄像机坐标
		if (this.z === 0) {
			camera.getWorldPosition(cameraWorldPosition);
			frustum.setFromProjectionMatrix(tempMat4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
			// Compute ground intersection of camera forward ray for view-center LOD
			const fwd = camera.getWorldDirection(tempVec3);
			if (fwd.y < -0.01) {
				const t = -cameraWorldPosition.y / fwd.y;
				viewCenterGround.copy(fwd).multiplyScalar(t).add(cameraWorldPosition);
			} else {
				// Looking up/horizontal — place center very far ahead
				viewCenterGround.copy(fwd).multiplyScalar(50000).add(cameraWorldPosition);
				viewCenterGround.y = 0;
			}
			// Boost radius proportional to camera altitude
			viewCenterRadius = Math.max(500, cameraWorldPosition.y * 2);
		}

		// 计算瓦片大小、包围盒等
		if (this._sizeInWorld < 0) {
			this.computeTileSize(loader.debug);
		}

		// （当前层级>地图最小层级 && 下载线程数<最大下载线程数）时下载或更新瓦片
		if (this.z >= minLevel && loader.downloadingThreads < Tile.maxLoads) {
			// 下载瓦片
			if (!this.model) {
				this._startLoad(loader);
				return;
			}

			// 更新脏瓦片
			if (this._isDirty && this.inFrustum) {
				// 先更新子瓦片再更新父瓦片，以加快显示
				const childrenUpdated = !this.subTiles?.some(child => child._isDirty);
				if (childrenUpdated) {
					this._startUpdate(loader);
					return;
				}
			}
		}

		// 子瓦片阴影取决于根瓦片
		if (this.model) {
			this.model.castShadow = this._root.castShadow;
			this.model.receiveShadow = this._root.receiveShadow;
		}

		// LOD
		this.LOD(params);

		// 递归更新子瓦片
		this.subTiles?.forEach(child => child.update(params));
	}

	/**
	 * LOD (Level of Detail).
	 * @param threshold - LOD 阈值
	 * @returns newTiles - 新创建的子瓦片数组
	 */
	protected LOD(params: TileUpdateParames) {
		const { loader, minLevel, maxLevel, maxLevelOf, LODThreshold } = params;
		const parentMerging = this.parent instanceof Tile && this.parent._merging;
		const max = maxLevelOf ? maxLevelOf(this.x, this.y, this.z) : maxLevel;
		let action = LODEvaluate(this, minLevel, max, LODThreshold);
		// No new detail under a tile merging its children
		if (action === LODAction.create && parentMerging) action = LODAction.none;
		this._merging = parentMerging || action === LODAction.remove;
		if (action === LODAction.create) {
			// console.log("create", this.name);
			const newTiles = createChildren(this, loader);
			this.add(...newTiles);
			this._subTiles = newTiles;
			this._subTiles.forEach(child => {
				child.updateMatrixWorld();
				this._root.dispatchEvent({ type: "tile-created", tile: child });
			});
		} else if (this._merging && !this.isLeaf) {
			this._merge(loader);
		}
		return action;
	}

	/**
	 * Merges the children back into the tile once they have morphed back to
	 * its surface, the finest levels first. Children not shown yet go at once.
	 */
	private _merge(loader: ITileLoader) {
		if (!this.model) return;
		const children = this.subTiles!;
		const shown = children.some(child => child.showing || !child.isLeaf);
		if (shown && children.some(child => !child.isLeaf || child.morph > 0)) return;
		this.morph = 1;
		this.showing = true;
		this.unLoad(loader, false);
	}

	/**
	 * Advances the morph of a drawn tile: towards its parent's surface while
	 * the parent merges its children, towards its own otherwise. A tile about
	 * to give way to its children finishes four times faster.
	 * @param step - morph covered in this frame at the normal pace
	 */
	public advanceMorph(step: number) {
		if (!this.showing) return;
		if (this.parent instanceof Tile && this.parent._merging) {
			this.morph = Math.max(0, this.morph - step);
		} else {
			this.morph = Math.min(1, this.morph + (this.isLeaf ? step : 4 * step));
			if (!this.isLeaf) this._split();
		}
	}

	/**
	 * Shows the children in place of the tile once all four have loaded and
	 * the tile has finished its own morph; they start on its surface. Until
	 * then, the loaded children stay hidden (a model is visible when created).
	 */
	private _split() {
		const children = this.subTiles;
		if (!children) return;
		const loaded = children.every(child => child.model);
		if (!this.showing) {
			children.forEach(child => child.model && (child.showing = loaded));
			this.showing = !loaded;
		} else if (loaded && !this._merging && this.morph >= 1) {
			children.forEach(child => {
				child.morph = 0;
				child.showing = true;
			});
			this.showing = false;
		} else {
			children.forEach(child => child.model && (child.showing = false));
		}
	}

	/**
	 * 检查4个兄弟瓦片全部下载完成时再显示
	 */
	private _checkVisible() {
		const parent = this.parent;
		if (parent instanceof Tile) {
			if (parent.model) {
				parent._split();
			} else {
				this.showing = true;
			}
		}
		return this;
	}

	/**
	 * 下载瓦片数据
	 * @param loader  - 瓦片加载器
	 */
	private async _startLoad(loader: ITileLoader) {
		this._isLoading = true;
		this._model = await loader.load(this);
		this._model.geometry.computeBoundingBox();
		this._setGroundPoint();
		this.isLeaf && this._checkVisible();
		this._isLoading = false;
		this._root.dispatchEvent({ type: "tile-loaded", tile: this });
		this.add(this._model);
	}

	/** The tile centre raised to the mean elevation of the loaded geometry */
	private _setGroundPoint() {
		const elevation = (this._model?.geometry as { elevation?: { min: number; max: number } } | undefined)?.elevation;
		if (!elevation || !Number.isFinite(elevation.min) || !Number.isFinite(elevation.max)) return;
		// The model spans the tile, its elevations along its local Z
		this._groundPoint = new Vector3(0, 0, (elevation.min + elevation.max) / 2).applyMatrix4(this.matrixWorld);
	}

	/**
	 * Whether the tile has nothing left to load, morph or refine: loaded and
	 * up to date, drawn at its own surface, and at the level of detail the
	 * camera calls for (as computed by the last update)
	 */
	public isSettled(params: TileUpdateParames): boolean {
		const { minLevel, maxLevel, maxLevelOf, LODThreshold } = params;
		if (this._isLoading || (this._isDirty && this.inFrustum)) return false;
		if (this.z >= minLevel && !this.model) return false;
		if (this.showing && this.morph < 1) return false;
		const parentMerging = this.parent instanceof Tile && this.parent._merging;
		if (this._merging && !this.isLeaf) return false;
		const max = maxLevelOf ? maxLevelOf(this.x, this.y, this.z) : maxLevel;
		const action = LODEvaluate(this, minLevel, max, LODThreshold);
		if (action === LODAction.create) return parentMerging;
		if (action === LODAction.remove) return this.isLeaf;
		return true;
	}

	/**
	 * 更新瓦片数据
	 * @param loader - 瓦片加载器
	 * @returns this
	 */
	private async _startUpdate(loader: ITileLoader) {
		if (!this.model) {
			return;
		}
		this._isLoading = true;
		this._model = await loader.update(this.model, this, this._updateMaterial, this._updateGeometry);
		this.model.geometry.computeBoundingBox();
		this._setGroundPoint();
		this._updateMaterial = false;
		this._updateGeometry = false;
		this._isLoading = false;
		this._root.dispatchEvent({ type: "tile-loaded", tile: this });
	}

	/**
	 * 更新瓦片数据
	 * @param updateMaterial - 是否更新材质
	 * @param updateGeometry - 是否更新几何体
	 * @returns this
	 */
	public updateData(updateMaterial: boolean, updateGeometry: boolean) {
		this.traverse(child => {
			if (child instanceof Tile && (child.model || child._isLoading)) {
				child._updateMaterial = updateMaterial;
				child._updateGeometry = updateGeometry;
			}
		});
		return this;
	}

	/**
	 * 销毁瓦片树重新创建，并加载数据，改变地图投影时必须调用它以生效
	 * @param loader - 瓦片加载器
	 * @returns this
	 */
	public reload(loader: ITileLoader) {
		return this.unLoad(loader, true);
	}

	/**
	 * 卸载瓦片 (包括其子瓦片)，释放资源
	 * @param loader - 瓦片加载器
	 * @param unLoadSelf - 是否卸载自身
	 * @returns this
	 */
	public unLoad(loader: ITileLoader, unLoadSelf = true) {
		// 卸载子瓦片
		if (this.subTiles) {
			this.subTiles.forEach(child => {
				child.unLoad(loader, true);
			});
			this.remove(...this.subTiles);
			this._subTiles = undefined;
		}
		// 卸载自己
		if (unLoadSelf && this.model) {
			loader.unload(this.model);
			this._root.dispatchEvent({ type: "tile-unload", tile: this });
			this._model = undefined;
		}
		// 卸载调试包围盒
		if (loader.debug > 1) {
			(this.getObjectByName("tilebox") as Mesh)?.geometry.dispose();
		}
		return this;
	}
}
